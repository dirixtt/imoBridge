"""Signer-independent embedding of one sign, and its training augmentation."""
import torch
from torch import nn
import torch.nn.functional as F

STEPS = 24
ASPECT = (16 / 9, 1.0)
FINGERS = [(0, *range(1 + 4 * k, 5 + 4 * k)) for k in range(5)]
JOINTS = [(f[i], f[i + 1], f[i + 2]) for f in FINGERS for i in range(3)]
TIPS = [4, 8, 12, 16, 20]
PAIRS = [(a, b) for i, a in enumerate(TIPS) for b in TIPS[i + 1:]] + [(t, 0) for t in TIPS] + [(4, 5), (4, 9), (4, 17)]


def order_slots(x):
    """Leftmost wrist first, a single hand always in slot zero."""
    key = torch.where(x[..., 42] > 0, x[..., 0], torch.full_like(x[..., 0], 9))
    return torch.where((key[..., 0] > key[..., 1])[..., None, None], x.flip(-2), x)


def mirror(x):
    y = x.clone()
    y[..., 0:42:2] = 1 - y[..., 0:42:2]
    y[..., :42] *= y[..., 42:]
    return order_slots(y)


def resting_hand(x):
    """Show or hide a passive hand. Dictionary signers rest it at the waist,
    while a phone or laptop camera often does not see it."""
    both = x[:, :, 0, 42] * x[:, :, 1, 42]
    one = (x[..., 42].sum(-1) == 1).float()
    wrist = x[..., :2]
    step = (wrist[:, 1:] - wrist[:, :-1]).abs().sum(-1) * (both[:, 1:] * both[:, :-1])[..., None]
    travel = step.sum(1)
    quiet = travel.argmin(1)
    b = torch.arange(len(x))
    passive = (both.mean(1) > 0.6) & (travel[b, quiet] < 0.35 * travel[b, 1 - quiet])
    hide = passive & (torch.rand(len(x)) < 0.5)
    x = x.clone()
    x[b[hide], :, quiet[hide]] = 0
    # Borrow a still hand from another clip and place it low in the frame.
    add = (one.mean(1) > 0.8) & (torch.rand(len(x)) < 0.4)
    if add.any():
        donor = x[torch.randint(len(x), (len(x),)), STEPS // 2, 0]
        xy = donor[:, :42].unflatten(-1, (21, 2))
        active = x[:, :, 0, 42]
        mean = (x[:, :, 0, :2] * active[..., None]).sum(1) / active.sum(1, keepdim=True).clamp(min=1)
        side = torch.sign(torch.rand(len(x)) - 0.5)
        place = torch.stack([mean[:, 0] + side * 0.1 * torch.rand(len(x)),
                             (mean[:, 1] + 0.12 + 0.2 * torch.rand(len(x)))], -1)
        still = torch.cat([(xy - xy[:, :1] + place[:, None]).flatten(1), donor[:, 42:]], -1)
        # Only fill an observed frame whose second slot is empty.
        free = (x[:, :, 1, 42] == 0) & (x[:, :, 0, 42] > 0) & add[:, None] & (donor[:, 42] > 0)[:, None]
        x[:, :, 1] = torch.where(free[..., None], still[:, None], x[:, :, 1])
    return order_slots(x)


def sample_times(n, frames):
    """Loose boundaries: trims, holds at either end and uneven speed."""
    lo = torch.rand(n, 1) * 0.36 - 0.18
    hi = 1 + torch.rand(n, 1) * 0.36 - 0.18
    t = torch.linspace(0, 1, STEPS)[None] ** (0.7 + 0.6 * torch.rand(n, 1))
    return ((lo + (hi - lo) * t).clamp(0, 1) * (frames - 1)).round().long()


def degrade(x):
    """What a phone or laptop tracker adds: held frames, jitter and lost hands."""
    n = len(x)
    at = torch.arange(STEPS, dtype=torch.float)[None]
    hold, offset = 1 + torch.rand(n, 1) * 1.8, torch.rand(n, 1)
    seen = ((torch.floor(at / hold + offset) - offset) * hold).round().clamp(0, STEPS - 1).long()
    x = x[torch.arange(n)[:, None], seen]
    xy, mask = x[..., :42].unflatten(-1, (21, 2)), x[..., 42:]
    angle, zoom = (torch.rand(n) - 0.5) * 0.5, 0.85 + 0.3 * torch.rand(n, 2)
    turn = torch.stack([torch.stack([angle.cos(), -angle.sin()], -1),
                        torch.stack([angle.sin(), angle.cos()], -1)], -2) * zoom[:, :, None]
    aspect = xy.new_tensor(ASPECT)
    xy = ((xy - 0.5) * aspect) @ turn[:, None, None].transpose(-1, -2) / aspect + 0.5
    xy = xy + torch.randn_like(xy) * 0.004 + torch.randn(n, STEPS, 2, 1, 2) * 0.006
    start, length = (torch.rand(n, 1) * STEPS).floor(), (torch.rand(n, 1) * 5).floor()
    lost = (at >= start) & (at < start + length)
    mask = mask * (~lost)[:, :, None, None] * (torch.rand(n, STEPS, 2, 1) > 0.05)
    return order_slots(torch.cat([(xy * mask[..., None]).flatten(-2), mask], -1))


def augment(x, camera=True):
    n, frames = x.shape[:2]
    x = x[torch.arange(n)[:, None], sample_times(n, frames)]
    x = resting_hand(x)
    flip = torch.rand(n) < 0.5
    x[flip] = mirror(x[flip])
    xy, mask = x[..., :42].unflatten(-1, (21, 2)), x[..., 42:, None]
    aspect = xy.new_tensor(ASPECT)
    angle = (torch.rand(n) - 0.5) * 0.5
    sx, sy = 0.8 + 0.4 * torch.rand(n), 0.8 + 0.4 * torch.rand(n)
    turn = torch.stack([torch.stack([angle.cos() * sx, -angle.sin() * sx], -1),
                        torch.stack([angle.sin() * sy, angle.cos() * sy], -1)], -2)
    xy = ((xy - 0.5) * aspect) @ turn[:, None, None] / aspect + 0.5
    xy = xy + torch.randn_like(xy) * 0.0025 + torch.randn(n, STEPS, 2, 1, 2) * 0.004
    x = torch.cat([(xy * mask).flatten(-2), x[..., 42:]], -1)
    x = order_slots(x * (torch.rand(n, STEPS, 1, 1) > 0.04))
    if camera:
        live = torch.rand(n) < 0.5
        x[live] = degrade(x[live])
    return x


def features(hands, angles):
    """Hand shape, path and spacing, free of position, zoom and camera side."""
    mask = hands[..., 42:43]
    xy = hands[..., :42].reshape(-1, STEPS, 2, 21, 2) * hands.new_tensor(ASPECT)
    wrist = xy[:, :, :, 0]
    bones = xy[:, :, :, 1:] - xy[:, :, :, :1]
    palm = (bones[:, :, :, [4, 8, 12, 16]] ** 2).sum(-1).clamp(min=1e-12).sqrt().mean(-1, keepdim=True)
    count = mask.sum((1, 2), keepdim=True).clamp(min=1)
    size = ((palm * mask).sum((1, 2), keepdim=True) / count).clamp(min=0.02)
    shape = (bones / palm.clamp(min=0.02)[..., None]).clamp(-4, 4).flatten(3) * mask
    center = (wrist * mask).sum((1, 2), keepdim=True) / count
    path = ((wrist - center) / size / 4).clamp(-4, 4) * mask
    both = mask[:, :, 0] * mask[:, :, 1]
    gap = ((wrist[:, :, 1] - wrist[:, :, 0]) / size[:, :, 0] / 4).clamp(-4, 4) * both
    x = torch.cat([torch.cat([shape, path, mask], -1).flatten(2), gap], -1)
    fast = torch.cat([x[:, 1:] - x[:, :-1], x[:, :1] * 0], 1)
    slow = torch.cat([x[:, 3:] - x[:, :-3], x[:, :3] * 0], 1)
    parts = [x, fast * 2, slow]
    if angles:
        parts.append(fingers(xy, bones, palm, mask))
    return torch.cat(parts, -1).transpose(1, 2)


def fingers(xy, bones, palm, mask):
    """Bend of each joint and fingertip distances. Neither depends on how the
    hand is turned in the picture, unlike the coordinates."""
    a, b, c = (list(i) for i in zip(*JOINTS))
    u, v = xy[:, :, :, b] - xy[:, :, :, a], xy[:, :, :, c] - xy[:, :, :, b]
    size = ((u ** 2).sum(-1).clamp(min=1e-12) * (v ** 2).sum(-1).clamp(min=1e-12)).sqrt().clamp(min=1e-5)
    cosine = (u * v).sum(-1) / size
    sine = (u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]) / size
    i, j = (list(k) for k in zip(*PAIRS))
    apart = ((xy[:, :, :, i] - xy[:, :, :, j]) ** 2).sum(-1).clamp(min=1e-12).sqrt()
    return (torch.cat([cosine, sine, (apart / palm.clamp(min=0.02)).clamp(max=4)], -1) * mask).flatten(2)


class Block(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv1d(width, width, 5, padding=2, groups=width), nn.BatchNorm1d(width),
            nn.Conv1d(width, 2 * width, 1), nn.SiLU(), nn.Dropout(0.2),
            nn.Conv1d(2 * width, width, 1), nn.BatchNorm1d(width))

    def forward(self, x):
        return x + self.net(x)


class SignEncoder(nn.Module):
    """Two variants are averaged in the app. One also sees finger angles."""

    def __init__(self, angles=True, width=192, size=192):
        super().__init__()
        self.angles = angles
        channels = 3 * (2 * 43 + 2) + angles * 2 * (2 * len(JOINTS) + len(PAIRS))
        self.net = nn.Sequential(
            nn.Conv1d(channels, width, 3, padding=1), nn.BatchNorm1d(width), nn.SiLU(),
            Block(width), Block(width), nn.AvgPool1d(2), Block(width), Block(width),
            nn.AvgPool1d(2), Block(width), nn.Flatten(), nn.Dropout(0.3),
            nn.Linear(width * STEPS // 4, size))

    def forward(self, hands):
        return F.normalize(self.net(features(hands, self.angles)), dim=-1)
