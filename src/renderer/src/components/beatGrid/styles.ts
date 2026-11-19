import type { ButtonProps } from '@chakra-ui/react'

/**
 * Buttons on the editor's dark studio surface. Pressed toggles (`aria-pressed`) light up neon
 * yellow; every control keeps a 2px neon focus ring for keyboard use.
 */
export const dawButton: ButtonProps = {
  variant: 'outline',
  size: 'sm',
  bg: 'daw.raised',
  color: 'daw.fg',
  borderColor: 'daw.borderStrong',
  fontVariantNumeric: 'tabular-nums',
  _hover: { bg: 'daw.hover' },
  _active: { bg: 'daw.hover' },
  _focusVisible: { outline: '2px solid', outlineColor: 'daw.neon', outlineOffset: '2px' },
  _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  css: {
    '&[aria-pressed=true]': {
      bg: 'daw.neon',
      color: 'daw.canvas',
      borderColor: 'daw.neon',
      '&:hover': { bg: 'daw.neonHover' }
    }
  }
}

/** The one primary action (Save) and the play button. */
export const dawPrimary: ButtonProps = {
  ...dawButton,
  variant: 'solid',
  bg: 'daw.neon',
  color: 'daw.canvas',
  borderColor: 'daw.neon',
  fontWeight: 'bold',
  _hover: { bg: 'daw.neonHover' },
  _active: { bg: 'daw.neonHover' }
}
