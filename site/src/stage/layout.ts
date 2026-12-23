export const stageSize = { w: 660, h: 470 }

/** A picture's board on a stage, as big as it can be within `most`, which is for a stage of `stageSize`. */
export function boardSize(picture: { w: number; h: number }, stage: { w: number; h: number }, most = { w: 620, h: 300 }) {
  const scale = Math.min(
    stage.w * (most.w / stageSize.w) / picture.w,
    stage.h * (most.h / stageSize.h) / picture.h,
  )
  return { width: picture.w * scale, height: picture.h * scale }
}

/** With big characters: whether they stand beside the picture. It's at least a third taller than wide, like a phone's screen. */
export const standsBeside = (picture: { w: number; h: number }) => picture.w / picture.h <= 0.75
