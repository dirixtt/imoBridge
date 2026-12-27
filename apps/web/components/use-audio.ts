import { useState, useEffect } from "react";
import { Player, canRoute, type AudioStatus } from "@bridge/audio/playback";
type Devices = MediaDevices & {
  selectAudioOutput?: () => Promise<MediaDeviceInfo>;
};
async function outputs() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter(
    (d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default",
  );
}
export function useAudio() {
  const [status, notify] = useState<AudioStatus>("idle");
  const [route, setRoute] = useState<string | null>("");
  const [player] = useState(
    () =>
      new Player(
        (message) => {
          if (message === "removed") setRoute(null);
          notify(message);
        },
        async () => (await outputs()).map((d) => d.deviceId),
      ),
  );
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const [supported, setSupported] = useState(true);
  const [picker, setPicker] = useState(false);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    const media = navigator.mediaDevices as Devices | undefined;
    let current = true,
      version = 0;
    async function refresh() {
      const check = ++version;
      const can = !!media?.enumerateDevices && canRoute(new Audio());
      const devices = can ? await outputs().catch(() => []) : [];
      if (!current || check !== version) return;
      setSupported(can);
      setPicker(can && !!media?.selectAudioOutput);
      setList(devices);
      player.checkDevices(devices.map((d) => d.deviceId));
    }
    function hide() {
      player.stop();
    }
    void refresh();
    media?.addEventListener("devicechange", refresh);
    window.addEventListener("pagehide", hide);
    return () => {
      current = false;
      media?.removeEventListener("devicechange", refresh);
      window.removeEventListener("pagehide", hide);
      player.stop("idle");
    };
  }, [player]);
  async function choose(id: string) {
    player.stop("idle");
    if (id === "picker") {
      try {
        const device = await (navigator.mediaDevices as Devices)
          .selectAudioOutput!();
        const devices = await outputs();
        if (!devices.some((d) => d.deviceId === device.deviceId)) throw Error();
        setList(devices);
        id = device.deviceId;
      } catch {
        notify("routeError");
        return;
      }
    }
    player.choose(id);
    setRoute(id);
  }
  function mute() {
    player.mute(!muted);
    setMuted(!muted);
  }
  const busy = status === "playing" || status === "preparing";
  return {
    player,
    muted,
    mute,
    status,
    choose,
    list,
    route,
    supported,
    picker,
    busy,
    blocked: muted || busy || route === null || status === "removed",
  };
}
