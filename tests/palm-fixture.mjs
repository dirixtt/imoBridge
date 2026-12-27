// Original synthetic test fixture. No person, camera or image assets.
export function palm(canvas, scale = 1, angle = 0) {
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#475462";
  ctx.fillRect(0, 0, 640, 480);
  ctx.translate(320, 240);
  ctx.scale(-scale, scale);
  ctx.rotate(angle);
  ctx.translate(-320, -240);
  const shape = (x, y, w, h, a) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const shade = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    shade.addColorStop(0, "#ad674b");
    shade.addColorStop(0.3, "#f1b18f");
    shade.addColorStop(0.75, "#efb991");
    shade.addColorStop(1, "#b86f4f");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, w / 2);
    ctx.fill();
    ctx.restore();
  };
  shape(330, 445, 116, 218, 0);
  shape(253, 153, 38, 193, -0.3);
  shape(313, 134, 39, 220, -0.045);
  shape(367, 148, 38, 204, 0.136);
  shape(422, 186, 32, 162, 0.42);
  shape(225, 262, 45, 191, -0.77);
  shape(334, 283, 184, 208, 0.02);
  shape(282, 317, 91, 134, -0.55);
}
