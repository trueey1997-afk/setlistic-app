import { Popover, Portal, Stack } from '@chakra-ui/react'

/**
 * The dropdown card the transport's split buttons open (metronome, key): portalled under its
 * anchor, so it floats over the waveform without moving the layout. Use inside a Popover.Root.
 */
export function FloatingCard({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Portal>
      <Popover.Positioner>
        <Popover.Content
          w="64"
          rounded="card"
          borderWidth="1px"
          bg="bg.panel"
          shadow="lg"
          css={{ '--popover-bg': 'colors.bg.panel' }}
        >
          <Popover.Body p="4">
            <Stack gap="4">{children}</Stack>
          </Popover.Body>
        </Popover.Content>
      </Popover.Positioner>
    </Portal>
  )
}
