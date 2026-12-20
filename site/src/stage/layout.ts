export const stageSize = { w: 660, h: 470 }

export function boardSize(picture: { w: number; h: number }, stage: { w: number; h: number }) {
  const scale = Math.min(
    stage.w * (620 / stageSize.w) / picture.w,
    stage.h * (300 / stageSize.h) / picture.h,
  )
  return { width: picture.w * scale, height: picture.h * scale }
}
