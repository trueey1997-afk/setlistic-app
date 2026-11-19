import { memo, useState } from 'react'
import { Button, HStack, Input, Text } from '@chakra-ui/react'
import { clampBpm } from '@shared/beatGrid'
import { dawButton } from './styles'

/** Small caption above / beside a control group. */
export function DawLabel({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Text
      as="span"
      fontSize="xs"
      fontWeight="semibold"
      color="daw.fgMuted"
      whiteSpace="nowrap"
      lineHeight="1"
    >
      {children}
    </Text>
  )
}

/** A bordered cluster of related controls in the top / bottom bar. */
export function ControlGroup({
  label,
  children,
  ...props
}: {
  label?: string
  children: React.ReactNode
} & React.ComponentProps<typeof HStack>): React.JSX.Element {
  return (
    <HStack
      gap="1.5"
      ps={label ? '3' : '1.5'}
      pe="1.5"
      h="11"
      rounded="chip"
      bg="daw.bg"
      borderWidth="1px"
      borderColor="daw.border"
      role="group"
      aria-label={label}
      {...props}
    >
      {label && <DawLabel>{label}</DawLabel>}
      {children}
    </HStack>
  )
}

/** BPM readout you can type into, with ±0.1 fine steps and a TAP button. */
export const TempoControl = memo(function TempoControl({
  bpm,
  onChange,
  onTap,
  tapCount
}: {
  bpm: number
  onChange: (bpm: number) => void
  onTap: () => void
  tapCount: number
}): React.JSX.Element {
  /** Text being typed; null shows the committed value */
  const [draft, setDraft] = useState<string | null>(null)

  function commit(): void {
    if (draft === null) return
    const n = Number(draft.replace(',', '.'))
    if (Number.isFinite(n) && n > 0) onChange(clampBpm(n))
    setDraft(null)
  }

  const step = (delta: number): void => onChange(clampBpm(bpm + delta))

  return (
    <ControlGroup label="BPM">
      <Button
        {...dawButton}
        size="xs"
        px="2"
        aria-label="ลด BPM 0.1"
        title="ลด 0.1 BPM"
        onClick={() => step(-0.1)}
      >
        −0.1
      </Button>
      <Input
        size="sm"
        w="20"
        h="8"
        px="1"
        textAlign="center"
        fontFamily="mono"
        fontSize="lg"
        fontWeight="bold"
        fontVariantNumeric="tabular-nums"
        color="daw.neon"
        bg="daw.canvas"
        borderColor="daw.borderStrong"
        inputMode="decimal"
        aria-label="Tempo (BPM) ลูกศรขึ้น/ลงปรับทีละ 0.1, Shift ทีละ 1"
        _focusVisible={{ outline: '2px solid', outlineColor: 'daw.neon', borderColor: 'daw.neon' }}
        value={draft ?? bpm.toFixed(2)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit()
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setDraft(null)
            step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : 0.1))
          }
        }}
      />
      <Button
        {...dawButton}
        size="xs"
        px="2"
        aria-label="เพิ่ม BPM 0.1"
        title="เพิ่ม 0.1 BPM"
        onClick={() => step(0.1)}
      >
        +0.1
      </Button>
      <Button
        {...dawButton}
        size="xs"
        minW="14"
        fontWeight="bold"
        letterSpacing="wider"
        aria-label={`แทปจังหวะ (T)${tapCount >= 2 ? `, แทปแล้ว ${tapCount} ครั้ง` : ''}`}
        title="แทปตามจังหวะเพลงเพื่อหา BPM (คีย์ T)"
        onClick={onTap}
      >
        TAP
        {tapCount > 0 && (
          <Text as="span" fontSize="2xs" color="daw.fgMuted" fontWeight="normal">
            ×{tapCount}
          </Text>
        )}
      </Button>
    </ControlGroup>
  )
})

/** What the nudge buttons and lane drags move: the audio track, or the beat grid. */
export type MoveTarget = 'track' | 'grid'

const NUDGES = [
  { ms: -10, label: '<−10ms', key: 'Shift+[' },
  { ms: -1, label: '−1ms', key: '[' },
  { ms: 1, label: '+1ms', key: ']' },
  { ms: 10, label: '+10ms>', key: 'Shift+]' }
] as const

const TARGET_NAME: Record<MoveTarget, string> = { track: 'แทร็ก', grid: 'ตาราง' }

/** Switch between moving the track and moving the grid. */
export const MoveTargetSwitch = memo(function MoveTargetSwitch({
  value,
  onChange
}: {
  value: MoveTarget
  onChange: (target: MoveTarget) => void
}): React.JSX.Element {
  return (
    <ControlGroup label="ขยับ">
      {(['track', 'grid'] as const).map((target) => (
        <Button
          key={target}
          {...dawButton}
          size="xs"
          aria-pressed={value === target}
          title={
            target === 'track'
              ? 'ลากคลื่นเสียง / ปุ่ม ±ms ขยับแทร็กให้ตรงตาราง (ตารางอยู่กับที่) · คีย์ G สลับ'
              : 'ปุ่ม ±ms ขยับตารางให้ตรงเสียง (เสียงอยู่กับที่) · คีย์ G สลับ'
          }
          onClick={() => onChange(target)}
        >
          {TARGET_NAME[target]}
        </Button>
      ))}
    </ControlGroup>
  )
})

/**
 * Fine shift buttons around a readout. Moving the track later is the grid moving earlier,
 * so the readout shows each in its own direction: the track's shift, or where bar 1 sits.
 */
export const NudgeGroup = memo(function NudgeGroup({
  target,
  offsetMs,
  onNudge
}: {
  target: MoveTarget
  offsetMs: number
  onNudge: (deltaMs: number) => void
}): React.JSX.Element {
  const name = TARGET_NAME[target]
  const buttons = (list: readonly (typeof NUDGES)[number][]): React.ReactNode =>
    list.map((n) => {
      const aria = `ขยับ${name}ไป${n.ms < 0 ? 'ก่อน' : 'หลัง'} ${Math.abs(n.ms)} มิลลิวินาที (${n.key})`
      return (
        <Button
          key={n.ms}
          {...dawButton}
          size="xs"
          px="2"
          fontFamily="mono"
          aria-label={aria}
          title={aria}
          onClick={() => onNudge(n.ms)}
        >
          {n.label}
        </Button>
      )
    })
  const shown = target === 'track' ? -offsetMs || 0 : offsetMs
  return (
    <ControlGroup label={`ขยับ${name}`}>
      {buttons(NUDGES.slice(0, 2))}
      <Text
        minW="20"
        textAlign="center"
        fontFamily="mono"
        fontSize="sm"
        fontWeight="semibold"
        fontVariantNumeric="tabular-nums"
        color="daw.fg"
        aria-live="polite"
        title={
          target === 'track'
            ? 'แทร็กถูกขยับไปจากตารางเท่าไร (+ = ช้าลง)'
            : 'ตำแหน่งของบาร์ 1 จังหวะ 1 นับจากต้นเพลง'
        }
      >
        {target === 'track' && shown > 0 ? '+' : ''}
        {shown.toFixed(1)} ms
      </Text>
      {buttons(NUDGES.slice(2))}
    </ControlGroup>
  )
})
