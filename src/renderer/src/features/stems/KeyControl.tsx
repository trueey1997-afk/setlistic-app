import { useState } from 'react'
import {
  Badge,
  Box,
  Button,
  Group,
  HStack,
  IconButton,
  Popover,
  Stack,
  Text
} from '@chakra-ui/react'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import type { MusicalKey } from '@shared/types'
import { transposeKey } from '@shared/music'
import { FloatingCard } from './FloatingCard'
import { glow, splitLook } from './splitButton'

const MINUS = '−'
const formatSemitones = (n: number): string => (n < 0 ? `${MINUS}${-n}` : `+${n}`)

/** Shifted-key color: mint green, apart from the metronome's cyan and the accent */
const PALETTE = 'success'
const PRESETS = [-2, -1, 0, 1, 2]

/**
 * Key shift as a split button, styled like the metronome's. While shifted it glows green and
 * shows the shift (+2, −1…); its main part then resets to 0. Otherwise the main part, like
 * the ▾, opens a card with a stepper, quick presets and a reset.
 */
export function KeyControl({
  pitch,
  onPitch,
  range,
  musicalKey,
  compact
}: {
  /** Semitones */
  pitch: number
  onPitch: (semitones: number) => void
  /** Largest shift either way */
  range: number
  /** The song's written key, to show where the shift lands */
  musicalKey: MusicalKey | null
  /** Small, icon-only (the inspector transport) */
  compact?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const shifted = pitch !== 0
  const size = compact ? '2xs' : 'md'
  const look = splitLook(shifted, PALETTE, compact)
  const landsOn = musicalKey ? transposeKey(musicalKey, pitch) : null
  const keyName = landsOn ? ` (คีย์ ${landsOn})` : ''

  const symbol = (
    <Box as="span" fontWeight="bold" letterSpacing="-0.05em" lineHeight="1" aria-hidden>
      ♯♭
    </Box>
  )

  return (
    <Popover.Root
      open={open}
      onOpenChange={(e) => setOpen(e.open)}
      positioning={{ placement: 'bottom-start', gutter: 6 }}
      lazyMount
      unmountOnExit
    >
      <Popover.Anchor asChild>
        <Group
          attached
          rounded="l2"
          boxShadow={shifted ? glow(PALETTE) : undefined}
          transition="box-shadow 0.15s"
          flexShrink={0}
        >
          <Button
            size={size}
            {...look}
            px={compact ? '1.5' : undefined}
            gap="1"
            aria-label={
              shifted
                ? `คีย์ ${formatSemitones(pitch)} ครึ่งเสียง${keyName} กดเพื่อกลับเป็น 0`
                : `เปลี่ยนคีย์${keyName}`
            }
            title={shifted ? `กดเพื่อกลับเป็น 0${keyName}` : `เปลี่ยนคีย์${keyName}`}
            onClick={() => (shifted ? onPitch(0) : setOpen(!open))}
          >
            {symbol}
            {!compact && 'Key'}
            {shifted && (
              <Badge
                size="xs"
                variant="solid"
                colorPalette={PALETTE}
                fontFamily="mono"
                px="1"
                aria-hidden
              >
                {formatSemitones(pitch)}
              </Badge>
            )}
          </Button>
          <Popover.Trigger asChild>
            <IconButton
              size={size}
              {...look}
              minW={compact ? '4' : '7'}
              px="0"
              borderStartWidth="1px"
              borderStartColor={shifted ? `${PALETTE}.muted` : 'border'}
              aria-label="ตั้งค่าคีย์"
              title="ตั้งค่าคีย์"
              _icon={{ boxSize: compact ? '3' : '4' }}
            >
              <ChevronDown />
            </IconButton>
          </Popover.Trigger>
        </Group>
      </Popover.Anchor>

      <FloatingCard>
        {/* Header: title + reset */}
        <HStack justify="space-between">
          <Popover.Title fontWeight="semibold">คีย์ (Key)</Popover.Title>
          <Button size="xs" variant="ghost" disabled={!shifted} onClick={() => onPitch(0)}>
            รีเซ็ต
          </Button>
        </HStack>

        {/* Stepper */}
        <HStack justify="space-between">
          <IconButton
            size="sm"
            variant="outline"
            aria-label="ลดคีย์ครึ่งเสียง"
            disabled={pitch <= -range}
            onClick={() => onPitch(pitch - 1)}
          >
            <Minus />
          </IconButton>
          <Stack gap="0" align="center" aria-live="polite">
            <Text
              fontFamily="mono"
              fontSize="2xl"
              fontWeight="bold"
              lineHeight="1.1"
              fontVariantNumeric="tabular-nums"
              color={shifted ? `${PALETTE}.fg` : 'fg.default'}
            >
              {formatSemitones(pitch)}
            </Text>
            <Text fontSize="xs" color="fg.muted">
              {landsOn ? `คีย์ ${landsOn}` : 'ครึ่งเสียง'}
            </Text>
          </Stack>
          <IconButton
            size="sm"
            variant="outline"
            aria-label="เพิ่มคีย์ครึ่งเสียง"
            disabled={pitch >= range}
            onClick={() => onPitch(pitch + 1)}
          >
            <Plus />
          </IconButton>
        </HStack>

        {/* Quick presets */}
        <HStack gap="1.5" justify="space-between" role="radiogroup" aria-label="เลือกคีย์ด่วน">
          {PRESETS.map((n) => {
            const picked = n === pitch
            return (
              <Button
                key={n}
                size="xs"
                flex="1"
                rounded="full"
                fontFamily="mono"
                variant={picked ? 'subtle' : 'outline'}
                colorPalette={picked ? PALETTE : 'gray'}
                borderWidth="1px"
                borderColor={picked ? `${PALETTE}.solid` : 'border'}
                role="radio"
                aria-checked={picked}
                onClick={() => onPitch(n)}
              >
                {n === 0 ? '0' : formatSemitones(n)}
              </Button>
            )
          })}
        </HStack>
      </FloatingCard>
    </Popover.Root>
  )
}
