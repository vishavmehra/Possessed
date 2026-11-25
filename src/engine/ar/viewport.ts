/**
 * Camera / video-fit maths for AR. Pure.
 *
 * MindAR's Controller estimates the marker pose for a pinhole camera with a 45 degree vertical field of
 * view at the VIDEO resolution (principal point at the image centre). Our three.js camera must reproduce
 * exactly that projection for the part of the video the container shows, otherwise the creature slides
 * off the packaging. The <video> is shown "cover"-fitted and centred, so the container sees a centred crop
 * of the video: horizontal crop keeps the vertical FOV, vertical crop narrows it.
 */

export const CONTROLLER_FOVY_DEG = 45
export const CONTROLLER_NEAR = 10
export const CONTROLLER_FAR = 100000

/** Reproduces Controller#getProjectionMatrix() (column-major OpenGL, 16 numbers) for an input size. */
export function controllerProjectionMatrix(inputWidth: number, inputHeight: number): number[] {
  const fovy = (CONTROLLER_FOVY_DEG * Math.PI) / 180
  const f = inputHeight / 2 / Math.tan(fovy / 2)
  const cx = inputWidth / 2
  const cy = inputHeight / 2
  const near = CONTROLLER_NEAR
  const far = CONTROLLER_FAR
  const proj = [
    [(2 * f) / inputWidth, 0, -((2 * cx) / inputWidth - 1), 0],
    [0, (2 * f) / inputHeight, -((2 * cy) / inputHeight - 1), 0],
    [0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near)],
    [0, 0, -1, 0],
  ]
  const out: number[] = []
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out.push(proj[j][i])
  return out
}

export interface ViewportInput {
  videoWidth: number
  videoHeight: number
  containerWidth: number
  containerHeight: number
  /** column-major projection from the Controller (or controllerProjectionMatrix) */
  projection: number[]
}

export interface ViewportResult {
  /** three.js PerspectiveCamera values */
  fov: number
  near: number
  far: number
  aspect: number
  /** CSS box for the <video> inside the container (cover-fit, centred; may overflow the container) */
  video: { width: number; height: number; left: number; top: number }
}

export function computeArViewport(i: ViewportInput): ViewportResult {
  const { videoWidth, videoHeight, containerWidth, containerHeight, projection: proj } = i
  const videoRatio = videoWidth / videoHeight
  const containerRatio = containerWidth / containerHeight
  let vw: number
  let vh: number
  if (videoRatio > containerRatio) {
    vh = containerHeight
    vw = vh * videoRatio
  } else {
    vw = containerWidth
    vh = vw / videoRatio
  }
  // fraction of the video's height that the container shows (1 when the video is wider than the container)
  const visibleHeightFraction = containerHeight / vh
  const fov = ((2 * Math.atan((1 / proj[5]) * visibleHeightFraction)) * 180) / Math.PI
  const near = proj[14] / (proj[10] - 1)
  const far = proj[14] / (proj[10] + 1)
  return {
    fov,
    near,
    far,
    aspect: containerWidth / containerHeight,
    video: { width: vw, height: vh, left: -(vw - containerWidth) / 2, top: -(vh - containerHeight) / 2 },
  }
}

/**
 * MindAR reports the pose of the marker with origin at its top-left corner in marker pixels. This matrix
 * (column-major) maps a unit square centred on the origin (x,y in -0.5..0.5, z up) onto the marker, so
 * everything inside the anchor group is measured in TARGET WIDTHS. Mirrors MindARThree's postMatrix.
 */
export function targetPostMatrixElements(markerWidth: number, markerHeight: number): number[] {
  const px = markerWidth / 2
  const py = markerHeight / 2
  const s = markerWidth
  // compose(position, identity quaternion, scale s) as a column-major 4x4
  return [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, px, py, 0, 1]
}
