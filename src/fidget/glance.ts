/** Phone orientation for the live camera view. Desktop keeps `active` false and uses the tilt instead. */
export const glance = {
  alpha: 0,
  beta: Math.PI / 2,
  gamma: 0,
  orient: 0,
  active: false,
};

export function bindGlance(target: Window) {
  const readScreen = () => {
    const angle = screen.orientation?.angle ?? 0;
    glance.orient = (angle * Math.PI) / 180;
  };
  const onDevice = (event: DeviceOrientationEvent) => {
    if (event.beta == null || event.gamma == null) return;
    glance.active = true;
    glance.alpha = ((event.alpha ?? 0) * Math.PI) / 180;
    glance.beta = (event.beta * Math.PI) / 180;
    glance.gamma = (event.gamma * Math.PI) / 180;
  };
  readScreen();
  target.addEventListener("deviceorientation", onDevice);
  screen.orientation?.addEventListener("change", readScreen);
  return () => {
    target.removeEventListener("deviceorientation", onDevice);
    screen.orientation?.removeEventListener("change", readScreen);
  };
}

let pendingCamera: Promise<MediaStream | null> | null = null;

/** Start the camera from the tap that opens the live view, so the permission prompt still counts. */
export function askCamera() {
  const previous = pendingCamera;
  const ask = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
  const next = ask
    ? ask({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      }).catch(() => null)
    : Promise.resolve(null);
  pendingCamera = next;
  if (previous) {
    void Promise.all([previous, next]).then(([stream, fresh]) => {
      if (pendingCamera !== next || !fresh || stream === fresh) return;
      stream?.getTracks().forEach((track) => track.stop());
    });
  }
}

export function cameraRequest() {
  return pendingCamera;
}
