import {
  Box,
  Button,
  Group,
  HStack,
  IconButton,
  Popover,
  Slider,
  Stack,
  Switch,
  Text
} from '@chakra-ui/react'
import { ChevronDown, Metronome, Volume2, VolumeX } from 'lucide-react'
import { METRONOME_SOUNDS, type MetronomeSound } from '@renderer/audio/metronome'
import { FloatingCard } from './FloatingCard'
import { glow, splitLook } from './splitButton'

const SOUND_LABEL: Record<MetronomeSound, string> = {
  click: 'Click',
  wood: 'Wood',
  beep: 'Beep',
  cowbell: 'Cowbell'
}

/** Metronome on-state color: cyan-blue, so it stands apart from the accent and the loop */
const PALETTE = 'info'

/**
 * Split button: the main part turns the metronome on / off, the ▾ opens a floating card with
 * an on/off switch, the click volume (0–100) and the click sound. The card is portalled, so it
 * floats over the waveform without moving the layout. Glows cyan while the metronome is on.
 */
export function MetronomeControl({
  on,
  onToggle,
  volume,
  onVolume,
  sound,
  onSound,
  title,
  compact
}: {
  on: boolean
  onToggle: (on: boolean) => void
  /** 0–1 */
  volume: number
  onVolume: (volume: number) => void
  sound: MetronomeSound
  onSound: (sound: MetronomeSound) => void
  /** Tooltip: tempo, signature, whether a grid is saved */
  title: string
  /** Icon-only, small (the inspector transport) */
  compact?: boolean
}): React.JSX.Element {
  const size = compact ? '2xs' : 'md'
  const percent = Math.round(volume * 100)
  const look = splitLook(on, PALETTE, compact)

  return (
    <Popover.Root positioning={{ placement: 'bottom-start', gutter: 6 }} lazyMount unmountOnExit>
      <Popover.Anchor asChild>
        <Group
          attached
          rounded="l2"
          boxShadow={on ? glow(PALETTE) : undefined}
          transition="box-shadow 0.15s"
          flexShrink={0}
        >
          {compact ? (
            <IconButton
              size={size}
              {...look}
              aria-pressed={on}
              aria-label="เมโทรนอม"
              title={title}
              onClick={() => onToggle(!on)}
            >
              <Metronome />
            </IconButton>
          ) : (
            <Button
              size={size}
              {...look}
              aria-pressed={on}
              title={title}
              onClick={() => onToggle(!on)}
            >
              <Metronome /> Metronome
            </Button>
          )}
          <Popover.Trigger asChild>
            <IconButton
              size={size}
              {...look}
              minW={compact ? '4' : '7'}
              px="0"
              borderStartWidth="1px"
              borderStartColor={on ? 'info.muted' : 'border'}
              aria-label="ตั้งค่าเมโทรนอม"
              title="ตั้งค่าเมโทรนอม"
              _icon={{ boxSize: compact ? '3' : '4' }}
            >
              <ChevronDown />
            </IconButton>
          </Popover.Trigger>
        </Group>
      </Popover.Anchor>

      <FloatingCard>
        {/* Header: title + on/off */}
        <HStack justify="space-between">
          <Popover.Title fontWeight="semibold">เมโทรนอม</Popover.Title>
          <Switch.Root
            size="sm"
            colorPalette={PALETTE}
            checked={on}
            onCheckedChange={(e) => onToggle(e.checked)}
          >
            <Switch.HiddenInput aria-label="เปิดเมโทรนอม" />
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Root>
        </HStack>

        {/* Volume */}
        <HStack gap="3">
          <Box color="fg.muted" flexShrink={0} aria-hidden css={{ '& svg': { boxSize: '4' } }}>
            {percent === 0 ? <VolumeX /> : <Volume2 />}
          </Box>
          <Slider.Root
            flex="1"
            size="sm"
            colorPalette={PALETTE}
            min={0}
            max={100}
            step={1}
            value={[percent]}
            onValueChange={(e) => onVolume(e.value[0] / 100)}
            aria-label={['ความดังเมโทรนอม']}
          >
            <Slider.Control>
              <Slider.Track>
                <Slider.Range />
              </Slider.Track>
              <Slider.Thumbs />
            </Slider.Control>
          </Slider.Root>
          <Text
            w="7"
            textAlign="right"
            fontFamily="mono"
            fontSize="xs"
            fontVariantNumeric="tabular-nums"
            color="fg.muted"
            aria-hidden
          >
            {percent}
          </Text>
        </HStack>

        {/* Sound */}
        <Stack gap="2">
          <Text textStyle="caption" id="metronome-sound-label">
            เสียง
          </Text>
          <HStack gap="1.5" wrap="wrap" role="radiogroup" aria-labelledby="metronome-sound-label">
            {METRONOME_SOUNDS.map((s) => {
              const picked = s === sound
              return (
                <Button
                  key={s}
                  size="xs"
                  rounded="full"
                  px="3"
                  variant={picked ? 'subtle' : 'outline'}
                  colorPalette={picked ? PALETTE : 'gray'}
                  borderWidth="1px"
                  borderColor={picked ? 'info.solid' : 'border'}
                  role="radio"
                  aria-checked={picked}
                  onClick={() => onSound(s)}
                >
                  {SOUND_LABEL[s]}
                </Button>
              )
            })}
          </HStack>
        </Stack>
      </FloatingCard>
    </Popover.Root>
  )
}
