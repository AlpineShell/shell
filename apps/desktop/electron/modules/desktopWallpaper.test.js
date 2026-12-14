import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const nodeRequire = createRequire(import.meta.url)
const { coverCropRect } = nodeRequire('./desktopWallpaper.js')

describe('coverCropRect', () => {
  it('keeps the full source when source and display aspect ratios match', () => {
    expect(coverCropRect(3840, 2160, 1920, 1080)).toEqual({ x: 0, y: 0, width: 3840, height: 2160 })
  })

  it('crops horizontally and centers when the source image is wider than the display', () => {
    expect(coverCropRect(3440, 1440, 1920, 1080)).toEqual({ x: 440, y: 0, width: 2560, height: 1440 })
  })

  it('crops vertically and centers when the source image is taller than the display', () => {
    expect(coverCropRect(1000, 1000, 2000, 1000)).toEqual({ x: 0, y: 250, width: 1000, height: 500 })
  })
})
