/**
 * Every Summon string lives here (DESIGN_DIRECTION §8 voice; no em dashes, single-character ellipsis).
 * copy.test.ts scans this module for em dashes and "undefined".
 */
import type { SegmentBackend } from '@/engine/vision'

export const copy = {
  title: 'Summon a specimen',
  intro: 'Set one product on a plain surface, frame it, and tap it. The lab cuts it free and gives it a body.',
  inputs: 'Camera, or a JPEG, PNG or WebP photo up to 15 MB.',
  privacy: 'Frames stay on this device. Only a small product-only crop is sent to identify.',

  summon: 'Summon specimen',
  upload: 'Upload a photo',
  uploadLabel: 'Upload specimen',
  example: 'Try the example',
  exampleCaption: 'Example specimen: Sauce Boss ketchup, a fictional demo product.',
  dropzone: 'Drop a photo here or press Enter to choose.',
  dropzoneHint: 'JPEG, PNG or WebP, up to 15 MB. You can also paste an image.',
  dropActive: 'Release to lay the photo on the table.',
  manyFiles: 'Several files arrived. The lab took the first one.',
  demoCrypt: 'Open the Demo Crypt',
  reading: 'Reading your photo…',

  cameraRequesting: 'Waiting for camera permission…',
  cameraReason: 'The camera frames your product. Frames are scored on this device and never uploaded.',
  capture: 'Capture',
  captureWaiting: 'Waiting for the first frame',
  closeCamera: 'Close camera',
  flipCamera: 'Switch camera',
  burst: 'Choosing the sharpest frame',
  cameraRetry: 'Try the camera again',
  cameraGuide: 'Fill the brackets with the product. Hold still for a moment when you capture.',

  usePhoto: 'Use this photo',
  replace: 'Replace photo',
  remove: 'Remove photo',
  reviewHint: 'Check the photo. Nothing leaves this device until you choose to identify.',

  selectHint: 'Tap the product to select it.',
  selectCentre: 'Select centre',
  reticle: 'Selection point. Arrow keys move it, Enter selects, Shift moves faster.',
  tapAdd: 'Add',
  tapRemove: 'Remove',
  tapModeLabel: 'Taps',
  undo: 'Undo',
  undoEmpty: 'No taps to undo yet',
  reset: 'Reset',
  resetEmpty: 'Nothing selected yet',
  showOriginal: 'Show original',
  hideOriginal: 'Show selection',
  looksRight: 'Looks right',
  stages: ['Examining specimen…', 'Finding its boundaries…', 'Separating the body…', 'Preparing its form…'],
  loadingModel: 'Loading the isolation model, the first time can take a while.',
  isolated: (pct: number) => `Specimen isolated. It fills ${pct} percent of the photo.`,
  refineHint: 'Wrong part? Switch taps to Remove and tap it. Missing a part? Tap it with Add.',
  maxPrompts: 'Tap limit reached. Undo or reset to keep refining.',

  isolateFailed: 'We could not separate it.',
  isolateSafe: 'Your photo is untouched.',
  isolateSuggestions: ['Tap the middle of the product.', 'Use a plainer background.', 'Undo the last tap, or reset and start again.'],
  flatFrameSuggestions: ['Photograph the product itself, filling most of the frame.', 'Or replace the photo with another one.'],

  modelIdle: 'Isolation model: not loaded',
  modelLoading: 'Preparing the creature engine…',
  modelReady: (b: string) => `Model ready · ${b}`,
  modelFallback: 'Colour fallback in use',

  skip: 'Skip',
  lifting: 'The specimen lifts free of the photo.',
  backToRefine: 'Back to isolation',

  bringToLife: 'Bring it to life',
  saving: 'Giving it a body…',
  saveFailed: 'Could not save the specimen.',
  saveSafe: 'Your photo and edits are still here.',
  saved: (name: string) => `${name} has a body. Opening the Possession Studio.`,
  missing: {
    accept: 'Confirm the isolation first',
    face: 'Confirm the face position first',
    name: 'Give the specimen a name first',
    category: 'Give it a category first',
    spirit: 'The spirit is still reading the specimen',
  },

  leaveTitle: 'Leave the lab?',
  leaveBody: 'The specimen has not been saved.',
  stay: 'Stay',
  leave: 'Leave',

  label: {
    annotation: 'Specimen label',
    isolation: 'Isolation',
    identity: 'Identity',
    facts: 'Facts',
    face: 'Face',
    spirit: 'Spirit and name',
    save: 'Save options',
    waitingIsolation: 'Waiting for the isolation.',
    waitingAccept: 'Accept the isolation to read the specimen.',
    colors: 'Colours',
    area: 'Coverage',
    backend: 'Method',
  },

  identifying: 'Asking the spirit what this is…',
  identifyDetail: 'Product crop only, 512 px',
  askAgain: 'Ask the spirit again',
  spiritLive: 'Spirit: live',
  spiritCache: 'Spirit: remembered',
  spiritOffline: 'Offline spirit',
  offlineNote: 'It cannot see your photo, so this is a guess from your words.',
  offlineWorks: 'Isolation and saving still work on this device.',
  manualLabel: 'What is it?',
  manualHint: 'A few words, for example "coffee mug" or "energy drink can".',
  manualSubmit: 'Guess from my words',
  rateLimited: (s: number) => `The spirit is busy. Try again in ${s} s.`,
  brandGuess: 'Brand guess, not confirmed',
  brandConfirm: 'This is the brand',

  fields: {
    productName: 'Product name',
    category: 'Category',
    brand: 'Brand',
    material: 'Material',
    likelyUse: 'Likely use',
    targetBuyer: 'Target buyer',
  },

  factsEmpty: 'No facts yet. Until you add some, this creature will say it does not know.',
  factKey: 'Fact',
  factValue: 'Detail',
  factAdd: 'Add a fact',
  factLimit: 'Fact limit reached',
  factConfirm: 'I confirm this is true',
  factRemove: (k: string) => `Remove fact ${k}`,
  factNeeds: 'Needs your confirmation',
  factKeyTooLong: 'Keep the fact under 80 characters.',
  factValueTooLong: 'Keep the detail under 400 characters.',

  faceHint: 'Drag the face into place, or focus it and use arrow keys.',
  faceHandle: 'Face position. Arrow keys move it, Shift moves faster.',
  faceSize: 'Face size',
  faceConfirm: 'Confirm face position',
  faceConfirmed: 'Face position confirmed',
  faceConfirmedShort: 'Face confirmed',
  awakeHint: 'It is awake. Check the label, then bring it to life.',
  previewHint: 'It woke with its face here. Confirm the face, or adjust it first.',
  beforeLive: 'Before it can live:',
  isolatingHint: 'The lab is cutting it free. Tap again to add or remove a part.',
  isolatedStamp: 'Isolated',
  faceAdjust: 'Adjust face',
  faceAdjusting: 'Face editor open. Drag the face, or use arrow keys.',
  faceAwake: (name: string) => `${name} opens its eyes.`,
  faceOff: 'The face has to sit on the product.',
  faceOffReason: 'Move the face back onto the product first',
  facePreview: 'Live preview of the face on your specimen',

  personality: 'Personality',
  personalityFrom: { spirit: 'Suggested by the spirit', category: 'Suggested by the category', yours: 'Chosen by you' },
  creatureName: 'Creature name',
  keepOriginal: 'Keep the original photo on this device',
  keepOriginalHint: 'Stored locally with the cutout. Never uploaded.',

  stageLabel: 'Specimen stage',

  trackingReady: (name: string) => `${name} can now find its packaging in Haunt.`,
  trackingFailed: 'Packaging tracking could not be prepared.',
  trackingFailedHint: 'The creature is saved. Haunt will try again when you open it.',

  protocol: {
    title: 'Ritual protocol',
    status: { waiting: 'Waiting', active: 'In progress', done: 'Done', failed: 'Failed, try again' },
    steps: {
      isolate: { name: 'Isolate', what: 'Cut the product free of its background, on this device.' },
      identify: { name: 'Identify', what: 'The spirit reads a 512 px product-only crop and names it.' },
      face: { name: 'Face', what: 'A face is placed from the cutout shape. You confirm where it sits.' },
      body: { name: 'Body', what: 'Saved to this device, then its packaging is prepared for Haunt.' },
    },
    model: {
      idle: 'Isolation model not loaded yet.',
      loading: 'Isolation model warming up on this device.',
      ready: (b: string) => `Isolation model ready, ${b}.`,
    },
    spirit: {
      unknown: 'Spirit Router not contacted yet.',
      reachable: 'Spirit Router answered last time.',
      offline: 'Spirit Router unreachable. The offline spirit will guess from your words.',
    },
  },
} as const

export const originText = {
  measured: 'Measured',
  guess: 'Guess',
  offline: 'Offline guess',
  yours: 'Yours',
  confirmed: 'Confirmed',
} as const

export const factSourceText = {
  visible_text: 'Read from pack',
  model_inference: 'Inferred',
  user_provided: 'Yours',
  verified_reference: 'Reference',
} as const

export function backendText(b: SegmentBackend): string {
  return b === 'mediapipe-gpu' ? 'neural, GPU' : b === 'mediapipe-cpu' ? 'neural, CPU' : 'colour-based'
}

/** Engine fallback reasons are terse codes or sentences; say them in words. */
export function fallbackText(reason: string | undefined): string {
  if (!reason) return ''
  return `Colour-based isolation: edges may be rough. Tap to refine. (${reason.replace(/[_-]+/g, ' ')})`
}

/** Spirit fallback reasons (SPIRIT.md) in words. */
export function spiritReasonText(reason: string | undefined): string {
  switch (reason) {
    case undefined:
    case '':
      return ''
    case 'manual':
      return 'Guessed from what you typed.'
    case 'router_unreachable':
    case 'network':
      return 'The Spirit Router is not reachable right now.'
    case 'timeout':
      return 'The spirit took too long to answer.'
    case 'rate_limited':
      return 'The spirit is answering too many questions.'
    case 'no_provider':
      return 'No AI provider is configured on the router.'
    default:
      // HTTP 5xx / gateway codes mean the router is down: say so in words, never leak "http 502" to a shopper
      if (/^http[\s_-]?5\d\d$/i.test(reason)) return 'The Spirit Router is not reachable right now.'
      if (/^http[\s_-]?\d{3}$/i.test(reason)) return 'The live spirit did not answer.'
      return `The live spirit did not answer (${reason.replace(/[_-]+/g, ' ')}).`
  }
}
