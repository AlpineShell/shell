import { describe, it, expect } from 'vitest'
import imageText from './imageText.js'

const { tidyRecognizedText } = imageText

describe('tidyRecognizedText', () => {
  it('keeps the lines, drops trailing spaces and the empty edges', () => {
    expect(tidyRecognizedText('\r\nInvoice 42   \r\nTotal: 18.50\r\n\r\n')).toBe('Invoice 42\nTotal: 18.50')
  })

  it('caps very long text', () => {
    expect(tidyRecognizedText('x'.repeat(30000))).toHaveLength(20000)
  })
})
