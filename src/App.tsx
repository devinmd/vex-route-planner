import { useState, useRef, useEffect, useMemo } from 'react'
import './App.css'
import { ArrowBigRight, ArrowLeft, ArrowRight, Bot, ChevronLeft, ChevronRight, Copy, FlipHorizontal, FlipVertical, Globe, GripVertical, Magnet, Pause, Play, Plus, RotateCcw, RotateCw, Spline, X } from 'lucide-react'
import { Analytics } from "@vercel/analytics/react"
import { fieldImages } from './constants'
import type { Auton, CodeLine, Point } from './types'
import { applyCodeEdit, codeText, normalizeCode, pointIdFromKey, syncCode } from './codeSync'
import { createAuton, loadAutons, nextAutonName, normalizeRotation, saveAutons } from './autons'
import { NumberInput } from './components/NumberInput'
import { IconButton } from './components/IconButton'
import { SelectInput } from './components/SelectInput'
import { Checkbox } from './components/Checkbox'

const MIN_PANEL_WIDTH = 220
const BOT_WIDTH_STORAGE_KEY = 'botWidth'
const DEFAULT_BOT_WIDTH = 14
const CODE_LINE_HEIGHT = 18

function PanelToggle({ collapsed, side, onToggle }: { collapsed: boolean; side: 'left' | 'right'; onToggle: () => void }) {
  // Chevron points toward the direction the panel will move: collapsing a left panel points left, expanding points right.
  const pointsLeft = (side === 'left') !== collapsed
  const label = `${collapsed ? 'Expand' : 'Collapse'} ${side} panel`
  return (
    <button
      className={`panel-toggle ${side}`}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onToggle}
    >
      {pointsLeft ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
    </button>
  )
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Autons (one per tab). The active one is edited through `points` / `nextId`, and every change is autosaved.
  const [initialStore] = useState(loadAutons)
  const [tabs, setTabs] = useState<Auton[]>(initialStore.tabs)
  const [activeTabId, setActiveTabId] = useState<string>(initialStore.activeId)
  const activeTab = tabs.find(t => t.id === activeTabId) ?? tabs[0]
  const points = activeTab.points
  const nextId = activeTab.nextId
  const setPoints = (next: Point[]) =>
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, points: next } : t))
  const setNextId = (next: number) =>
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, nextId: next } : t))
  // Field view rotation is stored with each auton
  const fieldRotation = activeTab.rotation
  const setFieldRotation = (next: number) =>
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, rotation: next } : t))
  const [editingTabId, setEditingTabId] = useState<string | null>(null)
  const [editingTabName, setEditingTabName] = useState<string>('')
  const [dragTabId, setDragTabId] = useState<string | null>(null)
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [fieldImageSrc, setFieldImageSrc] = useState<string>('override_h2h')
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [hoveredId, setHoveredId] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(
    () => (initialStore.tabs.find(t => t.id === initialStore.activeId) ?? initialStore.tabs[0]).points[0]?.id ?? null
  )
  const [robotProgress, setRobotProgress] = useState<number>(0)
  const [stopwatchMs, setStopwatchMs] = useState<number>(0)
  const [hoveredPathProgress, setHoveredPathProgress] = useState<number | null>(null)
  const [lastHoveredProgress, setLastHoveredProgress] = useState<number>(0)
  const [botWidth, setBotWidth] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem(BOT_WIDTH_STORAGE_KEY) ?? '')
      return Number.isFinite(saved) && saved >= 1 ? saved : DEFAULT_BOT_WIDTH
    } catch {
      return DEFAULT_BOT_WIDTH
    }
  })
  const [botLength, setBotLength] = useState<number>(15)
  const [maxSpeed, setMaxSpeed] = useState<number>(28.8)
  const [isRunning, setIsRunning] = useState<boolean>(false)
  const [showBot, setShowBot] = useState<boolean>(true)
  const [showArrows, setShowArrows] = useState<boolean>(true)
  const [showLines, setShowLines] = useState<boolean>(true)
  const [showGuideCoordinates, setShowGuideCoordinates] = useState<boolean>(true)
  const [snapToWholeInch, setSnapToWholeInch] = useState<boolean>(true)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [mouseFieldPos, setMouseFieldPos] = useState<{ x: number; y: number } | null>(null)

  // Autosave every auton (and which one is open) whenever anything changes
  useEffect(() => {
    saveAutons({ tabs, activeId: activeTabId })
  }, [tabs, activeTabId])

  // Move the point at `from` to position `to` in the route
  const reorderPoint = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= points.length || to >= points.length) return
    const oldFirstId = points[0].id
    const reordered = [...points]
    const [moved] = reordered.splice(from, 1)
    reordered.splice(to, 0, moved)
    // The first point is the start pose so it never waits; a former start point needs a real timeout now
    setPoints(reordered.map((p, i) => {
      if (i === 0) return { ...p, timeout: 0 }
      if (p.id === oldFirstId && p.timeout === 0) return { ...p, timeout: 1000 }
      return p
    }))
  }

  const endPointDrag = () => {
    setDragIndex(null)
    setDragOverIndex(null)
  }

  const resetPlayback = () => {
    setIsRunning(false)
    setStopwatchMs(0)
    setRobotProgress(0)
    setHoveredPathProgress(null)
  }

  const switchTab = (id: string) => {
    const target = tabs.find(t => t.id === id)
    if (!target || id === activeTabId) return
    setActiveTabId(id)
    setSelectedId(target.points[0]?.id ?? null)
    resetPlayback()
  }

  const addTab = (name?: string, newPoints?: Point[], rotation?: number, code?: CodeLine[]) => {
    const tab = createAuton(name ?? nextAutonName(tabs), newPoints, rotation, code)
    setTabs(prev => [...prev, tab])
    setActiveTabId(tab.id)
    setSelectedId(tab.points[0]?.id ?? null)
    resetPlayback()
  }

  // Copy an auton (points, rotation and edited code) into a new tab right after the original
  const duplicateTab = (id: string) => {
    const source = tabs.find(t => t.id === id)
    if (!source) return
    const baseName = `${source.name} copy`
    let name = baseName
    for (let n = 2; tabs.some(t => t.name === name); n++) name = `${baseName} ${n}`
    const copy = {
      ...createAuton(name, structuredClone(source.points), source.rotation, source.code ? structuredClone(source.code) : undefined),
      nextId: source.nextId
    }
    setTabs(prev => {
      const index = prev.findIndex(t => t.id === id)
      return [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)]
    })
    setActiveTabId(copy.id)
    setSelectedId(copy.points[0]?.id ?? null)
    resetPlayback()
  }

  // Move a tab to the position of another tab
  const reorderTab = (fromId: string, toId: string) => {
    if (fromId === toId) return
    setTabs(prev => {
      const from = prev.findIndex(t => t.id === fromId)
      const to = prev.findIndex(t => t.id === toId)
      if (from === -1 || to === -1) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  const endTabDrag = () => {
    setDragTabId(null)
    setDragOverTabId(null)
  }

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return
    const index = tabs.findIndex(t => t.id === id)
    if (index === -1) return
    if (!window.confirm(`Delete "${tabs[index].name}"? This can't be undone.`)) return
    const remaining = tabs.filter(t => t.id !== id)
    setTabs(remaining)
    if (id === activeTabId) {
      const next = remaining[Math.min(index, remaining.length - 1)]
      setActiveTabId(next.id)
      setSelectedId(next.points[0]?.id ?? null)
      resetPlayback()
    }
  }

  const commitTabRename = () => {
    const name = editingTabName.trim()
    if (editingTabId !== null && name !== '') {
      setTabs(prev => prev.map(t => t.id === editingTabId ? { ...t, name } : t))
    }
    setEditingTabId(null)
  }

  // Remember the bot width between visits
  useEffect(() => {
    try {
      localStorage.setItem(BOT_WIDTH_STORAGE_KEY, String(botWidth))
    } catch {
      // storage unavailable (private mode, blocked); the setting just won't persist
    }
  }, [botWidth])
  const [leftWidth, setLeftWidth] = useState<number>(600)
  const [rightWidth, setRightWidth] = useState<number>(340)
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(false)
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(false)
  const [isResizing, setIsResizing] = useState<boolean>(false)

  // Drag a panel edge to resize it. `direction` is +1 when dragging right grows the panel (left panel), -1 for the right panel.
  const startResize = (e: React.PointerEvent, side: 'left' | 'right') => {
    if ((side === 'left' && leftCollapsed) || (side === 'right' && rightCollapsed)) return
    e.preventDefault()
    const startX = e.clientX
    const startWidth = side === 'left' ? leftWidth : rightWidth
    const direction = side === 'left' ? 1 : -1
    const setWidth = side === 'left' ? setLeftWidth : setRightWidth
    setIsResizing(true)

    const onMove = (ev: PointerEvent) => {
      const maxWidth = Math.max(MIN_PANEL_WIDTH, window.innerWidth * 0.6)
      const next = startWidth + (ev.clientX - startX) * direction
      setWidth(Math.min(maxWidth, Math.max(MIN_PANEL_WIDTH, next)))
    }
    const onUp = () => {
      setIsResizing(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Helper to get the effective theta for a point
  // For non-last points: angle to next point
  // For last point: use stored theta value
  const getEffectiveTheta = (index: number): number => {
    if (index < points.length - 1) {
      // Calculate angle to next point in degrees
      const dx = points[index + 1].x - points[index].x
      const dy = points[index + 1].y - points[index].y
      // In canvas: positive Y is down. atan2(dy, dx) gives:
      // 0 = right, π/2 = down, π/-π = left, -π/2 = up
      // We want: 0 = up, 90 = right, 180 = down, 270 = left
      // So: theta = (atan2 + π/2) * 180/π, normalized to 0-360
      const radians = Math.atan2(dy, dx)
      let degrees = ((radians + Math.PI / 2) * 180) / Math.PI
      // Normalize to 0-360
      while (degrees < 0) degrees += 360
      while (degrees >= 360) degrees -= 360
      return degrees
    } else {
      // Last point uses stored theta
      return points[index].theta
    }
  }

  // Code generated from the route; each line is keyed by its point so user edits can follow it
  const generatedCodeLines = useMemo(() => {
    if (points.length === 0) return []
    const lines: { key: string; text: string }[] = []
    points.forEach((point, index) => {
      const x = Math.round(point.fieldX * 10) / 10
      const y = Math.round(point.fieldY * 10) / 10
      if (index === 0) {
        const theta = Math.round(getEffectiveTheta(0) * 10) / 10
        lines.push({ key: `${point.id}:pose`, text: `chassis.setPose(${x}, ${y}, ${theta});` })
      } else {
        lines.push({ key: `${point.id}:gap`, text: '' })
        lines.push({ key: `${point.id}:turn`, text: `chassis.turnToPoint(${x}, ${y}, 500, {.forwards=${point.forwards}, .maxSpeed=${point.speed}, .minSpeed=0, .earlyExitRange=0}, false);` })
        lines.push({ key: `${point.id}:move`, text: `chassis.moveToPoint(${x}, ${y}, ${point.timeout}, {.forwards=${point.forwards}, .maxSpeed=${point.speed}, .minSpeed=0, .earlyExitRange=0}, false);` })
      }
    })
    return lines
  }, [points])

  // What the Code panel shows: generated code merged with the user's edits
  const codeLines = useMemo(() => syncCode(activeTab.code, generatedCodeLines), [activeTab.code, generatedCodeLines])
  const codeIsCustomized = codeText(codeLines) !== codeText(generatedCodeLines)
  const codeEditorRef = useRef<HTMLTextAreaElement>(null)
  const setCode = (next: CodeLine[] | undefined) =>
    setTabs(prev => prev.map(t => {
      if (t.id !== activeTabId) return t
      const updated = { ...t, code: next }
      if (!next) delete updated.code
      return updated
    }))
  const handleCodeChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setCode(applyCodeEdit(codeLines, e.target.value))
    keepCaretVisible(e.target)
  }
  // Clicking or moving the caret onto a generated line selects that point
  const selectPointAtCaret = (el: HTMLTextAreaElement) => {
    const lineIndex = el.value.slice(0, el.selectionStart).split('\n').length - 1
    const pointId = pointIdFromKey(codeLines[lineIndex]?.key ?? null)
    if (pointId !== null && points.some(p => p.id === pointId)) setSelectedId(pointId)
  }
  // The textarea is as tall as its text, so scroll the panel ourselves to follow the caret
  const keepCaretVisible = (el: HTMLTextAreaElement) => {
    const scroller = el.closest('#code-preview')
    if (!scroller) return
    const lineIndex = el.value.slice(0, el.selectionStart).split('\n').length - 1
    const caretTop = el.getBoundingClientRect().top + lineIndex * CODE_LINE_HEIGHT
    const box = scroller.getBoundingClientRect()
    if (caretTop < box.top) scroller.scrollBy(0, caretTop - box.top)
    else if (caretTop + CODE_LINE_HEIGHT > box.bottom) scroller.scrollBy(0, caretTop + CODE_LINE_HEIGHT - box.bottom)
  }

  const rafRef = useRef<number | null>(null)
  const lastTimeRef = useRef<number | null>(null)

  // points
  const POINT_RADIUS = 30
  const POINT_COLOR = '#00ff00a0'
  const POINT_BORDER_COLOR = '#ffffff80'
  const POINT_BORDER_WIDTH = 0
  const TEXT_COLOR = '#ffffff'
  // path line
  const LINE_COLOR = '#ff00ff80'
  const LINE_WIDTH = 5
  // robot
  const ROBOT_COLOR = '#ffffff30'
  const BOT_BORDER_COLOR = '#000000'
  const BOT_BORDER_WIDTH_IN = 0 // inches
  // arrows
  const ARROW_COLOR = '#FFFF00ff'
  // const ARROW_COLOR = '#00ffff80'
  const ARROW_THICKNESS_PX = 3
  const ARROW_HEAD_ANGLE = Math.PI / 6
  const ARROW_HEAD_LENGTH_IN = 2
  const ARROW_MAIN_LENGTH_IN = 6

  // Load the image
  useEffect(() => {
    // console.log('load image')
    const img = new Image()
    img.src = fieldImages[fieldImageSrc as keyof typeof fieldImages]
    img.onload = () => {
      setImage(img)
      const canvas = canvasRef.current
      if (canvas) {
        canvas.width = img.width
        canvas.height = img.height
      }
    }
  }, [fieldImageSrc])

  // Draw canvas
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !image) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return


    // Everything is drawn in unrotated field-pixel space; the view rotation is a canvas transform.
    const rotationRad = (fieldRotation * Math.PI) / 180
    const viewCenter = image.width / 2
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.translate(viewCenter, viewCenter)
    ctx.rotate(rotationRad)
    ctx.translate(-viewCenter, -viewCenter)

    // Text stays upright whatever the view rotation is
    const fillTextUpright = (text: string, x: number, y: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(-rotationRad)
      ctx.fillText(text, 0, 0)
      ctx.restore()
    }

    // Draw background image
    ctx.drawImage(image, 0, 0)

    // Draw lines connecting points
    if (showLines && points.length > 1) {
      ctx.strokeStyle = LINE_COLOR
      ctx.lineWidth = LINE_WIDTH
      ctx.beginPath()
      // use fieldToPixelCoords to ensure lines connect the displayed centers
      const start = fieldToPixelCoords(points[0].fieldX, points[0].fieldY)
      ctx.moveTo(start.x, start.y)
      for (let i = 1; i < points.length; i++) {
        const pt = fieldToPixelCoords(points[i].fieldX, points[i].fieldY)
        ctx.lineTo(pt.x, pt.y)
      }
      ctx.stroke()
    }

    if (showGuideCoordinates) {
      const edge = 72 - 3

      ctx.fillStyle = "#FFFF00"
      ctx.font = 'bold 40px Arial'
      ctx.textBaseline = 'middle'

      // Align each label toward the side of the screen it sits on so it stays inside the canvas at any rotation
      const drawGuide = (text: string, fx: number, fy: number) => {
        const p = fieldToPixelCoords(fx, fy)
        const dx = p.x - viewCenter
        const dy = p.y - viewCenter
        const screenX = viewCenter + dx * Math.cos(rotationRad) - dy * Math.sin(rotationRad)
        const rel = (screenX - viewCenter) / viewCenter
        ctx.textAlign = rel < -0.4 ? 'left' : rel > 0.4 ? 'right' : 'center'
        fillTextUpright(text, p.x, p.y)
      }

      drawGuide("(0, 0)", 0, 0)
      drawGuide("180°", 0, -edge)
      drawGuide("0°", 0, edge)
      drawGuide("(-72, 72)", -edge, edge)
      drawGuide("(-72, -72)", -edge, -edge)
      drawGuide("270°", -edge, 0)
      drawGuide("(72, 72)", edge, edge)
      drawGuide("(72, -72)", edge, -edge)
      drawGuide("90°", edge, 0)
    }

    // Draw points (center at field coords)
    points.forEach((point, index) => {
      const isHovered = hoveredId === point.id
      const isSelected = selectedId === point.id

      const center = fieldToPixelCoords(point.fieldX, point.fieldY)

      ctx.fillStyle = POINT_COLOR
      ctx.beginPath()
      ctx.arc(center.x, center.y, POINT_RADIUS, 0, Math.PI * 2)
      ctx.fill()

      // Draw border (thicker for hover and white for selection)
      let borderWidth = POINT_BORDER_WIDTH
      let borderColor = POINT_BORDER_COLOR

      if (isSelected) {
        borderWidth = 4
        borderColor = '#FFFFFF'
      } else if (isHovered) {
        borderWidth = POINT_BORDER_WIDTH + 4
        borderColor = POINT_BORDER_COLOR
      }

      if (borderWidth > 0) {
        ctx.strokeStyle = borderColor
        ctx.lineWidth = borderWidth
        ctx.stroke()
      }

      // Draw index text
      ctx.fillStyle = TEXT_COLOR
      ctx.font = 'bold 40px Arial'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      fillTextUpright((index).toString(), center.x, center.y)
    })

    // Draw exit-direction arrows at each point (pointing toward the next point)
    if (showArrows && points.length > 0) {
      const pixelsPerInch = image.width / 144
      const arrowLenInches = ARROW_MAIN_LENGTH_IN // arrow length in inches
      const arrowLen = arrowLenInches * pixelsPerInch

      for (let i = 0; i < points.length; i++) {
        const p = points[i]
        const center = fieldToPixelCoords(p.fieldX, p.fieldY)

        // determine exit direction: for last point use its theta; for others use angle to next point
        let angle = 0
        if (i < points.length - 1) {
          // Point to next point
          const next = points[i + 1]
          angle = Math.atan2(next.y - p.y, next.x - p.x)
        } else {
          // Last point: use stored theta value
          const thetaDeg = points[i].theta
          angle = (thetaDeg - 90) * (Math.PI / 180)
        }

        // Arrow starts from center of circle and extends outward
        const startX = center.x
        const startY = center.y
        const endX = startX + Math.cos(angle) * arrowLen
        const endY = startY + Math.sin(angle) * arrowLen

        // Check if the NEXT point is backwards - if so, reverse only the triangle at this point
        let arrowAngle = angle
        if (i < points.length - 1 && !points[i + 1].forwards) {
          arrowAngle = angle + Math.PI // Reverse triangle by 180 degrees
        }

        const headLenPx = ARROW_HEAD_LENGTH_IN * pixelsPerInch

        // Draw the line
        ctx.strokeStyle = ARROW_COLOR
        ctx.lineWidth = ARROW_THICKNESS_PX
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(startX, startY)
        ctx.lineTo(endX, endY)
        ctx.stroke()

        // Draw the arrowhead with potentially reversed angle
        ctx.save()
        ctx.fillStyle = ARROW_COLOR
        ctx.beginPath()
        ctx.moveTo(endX, endY)
        ctx.lineTo(
          endX - headLenPx * Math.cos(arrowAngle - ARROW_HEAD_ANGLE),
          endY - headLenPx * Math.sin(arrowAngle - ARROW_HEAD_ANGLE)
        )
        ctx.lineTo(
          endX - headLenPx * Math.cos(arrowAngle + ARROW_HEAD_ANGLE),
          endY - headLenPx * Math.sin(arrowAngle + ARROW_HEAD_ANGLE)
        )
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
    }

    // Draw robot
    const displayProgress = hoveredPathProgress !== null ? hoveredPathProgress : robotProgress
    const robotData = getRobotPositionAndRotation(displayProgress)
    if (showBot && robotData && image) {
      const pixelsPerInch = image.width / 144
      const robotPixelWidth = botWidth * pixelsPerInch
      const robotPixelLength = botLength * pixelsPerInch

      ctx.save()
      ctx.fillStyle = ROBOT_COLOR
      ctx.translate(robotData.x, robotData.y)
      ctx.rotate(robotData.rotation)
      ctx.fillRect(
        -robotPixelLength / 2,
        -robotPixelWidth / 2,
        robotPixelLength,
        robotPixelWidth
      )

      // draw border inside the robot box
      const borderPx = BOT_BORDER_WIDTH_IN * pixelsPerInch
      if (borderPx > 0) {
        const inset = borderPx / 2
        ctx.lineWidth = borderPx
        ctx.strokeStyle = BOT_BORDER_COLOR
        ctx.strokeRect(
          -robotPixelLength / 2 + inset,
          -robotPixelWidth / 2 + inset,
          robotPixelLength - inset * 2,
          robotPixelWidth - inset * 2
        )
      }

      ctx.restore()

      // Draw robot front arrow (from center to front face)
      const frontX = robotData.x + Math.cos(robotData.rotation) * (robotPixelLength / 2)
      const frontY = robotData.y + Math.sin(robotData.rotation) * (robotPixelLength / 2)
      const robotHeadPx = ARROW_HEAD_LENGTH_IN * pixelsPerInch

      // Determine if robot is heading to a backwards point
      let arrowAngle = robotData.rotation
      if (points.length >= 2) {
        // Find which point the robot is heading towards based on progress
        let totalLength = 0
        const segmentLengths: number[] = []
        for (let i = 0; i < points.length - 1; i++) {
          const dx = points[i + 1].x - points[i].x
          const dy = points[i + 1].y - points[i].y
          const length = Math.sqrt(dx * dx + dy * dy)
          segmentLengths.push(length)
          totalLength += length
        }

        if (totalLength > 0) {
          const targetDistance = totalLength * displayProgress
          let currentDistance = 0

          for (let i = 0; i < segmentLengths.length; i++) {
            if (currentDistance + segmentLengths[i] >= targetDistance) {
              // Robot is on segment i, heading to points[i+1]
              if (!points[i + 1].forwards) {
                arrowAngle = robotData.rotation + Math.PI
              }
              break
            }
            currentDistance += segmentLengths[i]
          }
        }
      }

      // Draw the line
      ctx.strokeStyle = ARROW_COLOR
      ctx.lineWidth = ARROW_THICKNESS_PX
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(robotData.x, robotData.y)
      ctx.lineTo(frontX, frontY)
      ctx.stroke()

      // Draw the arrowhead at the end of the line. When driving backwards the head is flipped
      // (pointing back toward the center) and its base sits on the front face, so it stays inside the bot.
      const isBackwards = arrowAngle !== robotData.rotation
      const headInset = isBackwards ? robotHeadPx * Math.cos(ARROW_HEAD_ANGLE) : 0
      const tipX = frontX - Math.cos(robotData.rotation) * headInset
      const tipY = frontY - Math.sin(robotData.rotation) * headInset
      ctx.save()
      ctx.fillStyle = ARROW_COLOR
      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(
        tipX - robotHeadPx * Math.cos(arrowAngle - ARROW_HEAD_ANGLE),
        tipY - robotHeadPx * Math.sin(arrowAngle - ARROW_HEAD_ANGLE)
      )
      ctx.lineTo(
        tipX - robotHeadPx * Math.cos(arrowAngle + ARROW_HEAD_ANGLE),
        tipY - robotHeadPx * Math.sin(arrowAngle + ARROW_HEAD_ANGLE)
      )
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
  }, [fieldRotation, image, points, hoveredId, selectedId, robotProgress, hoveredPathProgress, lastHoveredProgress, botLength, botWidth, showBot, showLines, showArrows, isRunning, showGuideCoordinates])

  // Calculate the duration of a segment from field distance and its speed percentage.
  const getSegmentDurationMs = (index: number) => {
    const start = points[index]
    const end = points[index + 1]
    const distanceInches = Math.hypot(end.fieldX - start.fieldX, end.fieldY - start.fieldY)
    const speedInchesPerSecond = (end.speed / 127) * maxSpeed
    return speedInchesPerSecond > 0 ? (distanceInches / speedInchesPerSecond) * 1000 : 0
  }

  // Calculate total simulation duration from travel time plus each segment's timeout.
  const getTotalSimulationDuration = () => {
    if (points.length < 2) return 0
    let totalMs = 0
    for (let i = 0; i < points.length - 1; i++) {
      totalMs += getSegmentDurationMs(i) + points[i + 1].timeout
    }
    return totalMs
  }

  const getTotalRouteTime = () => {
    return getTotalSimulationDuration()
  }

  // Get distance-based path progress for the elapsed real-world simulation time.
  const getProgressFromElapsedTime = (elapsedMs: number) => {
    if (points.length < 2) return 0
    const totalMs = getTotalSimulationDuration()
    if (totalMs <= 0) return 0

    const totalPixelDistance = points.reduce((total, point, index) => {
      if (index === 0) return total
      return total + Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y)
    }, 0)

    let elapsedBeforeSegment = 0
    let pixelDistanceBeforeSegment = 0
    for (let i = 0; i < points.length - 1; i++) {
      const travelDuration = getSegmentDurationMs(i)
      const segmentDuration = travelDuration + points[i + 1].timeout
      const segmentPixelDistance = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)

      if (elapsedMs <= elapsedBeforeSegment + travelDuration) {
        const segmentProgress = travelDuration > 0
          ? (elapsedMs - elapsedBeforeSegment) / travelDuration
          : 1
        return Math.min(1, (pixelDistanceBeforeSegment + segmentPixelDistance * segmentProgress) / totalPixelDistance)
      }

      // Hold the robot at the destination while its timeout elapses.
      if (elapsedMs <= elapsedBeforeSegment + segmentDuration) {
        return Math.min(1, (pixelDistanceBeforeSegment + segmentPixelDistance) / totalPixelDistance)
      }

      elapsedBeforeSegment += segmentDuration
      pixelDistanceBeforeSegment += segmentPixelDistance
    }

    return 1
  }

  // Simulation loop: animate robotProgress from 0 -> 1 based on point timeouts
  useEffect(() => {
    if (!isRunning) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      lastTimeRef.current = null
      return
    }

    const totalMs = getTotalSimulationDuration()
    if (totalMs === 0) {
      setIsRunning(false)
      return
    }

    const startTime = performance.now() - stopwatchMs

    const step = (time: number) => {
      const elapsedMs = Math.min(time - startTime, totalMs)
      setStopwatchMs(elapsedMs)
      const progress = getProgressFromElapsedTime(elapsedMs)

      setRobotProgress(progress)

      if (elapsedMs >= totalMs) {
        // stop when the full route timeline has elapsed
        setIsRunning(false)
      } else {
        rafRef.current = requestAnimationFrame(step)
      }
    }

    rafRef.current = requestAnimationFrame(step)

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [isRunning, points, maxSpeed])

  const formatStopwatch = (timeMs: number) => {
    const totalCentiseconds = Math.floor(timeMs / 10)
    const minutes = Math.floor(totalCentiseconds / 6000)
    const seconds = Math.floor((totalCentiseconds % 6000) / 100)
    const centiseconds = totalCentiseconds % 100
    return `${minutes}:${seconds.toString().padStart(2, '0')}.${centiseconds.toString().padStart(2, '0')}`
  }

  // Handle Delete key to remove selected point
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only delete when the canvas is focused to avoid removing points while typing in inputs
      const active = document.activeElement
      const canvasEl = canvasRef.current as HTMLCanvasElement | null
      if ((e.key === 'Backspace' || e.key === 'Delete') && selectedId !== null && active === canvasEl) {
        const remainingPoints = points
          .filter(p => p.id !== selectedId)
          .map((point, index) => index === 0 ? { ...point, timeout: 0 } : point)
        setPoints(remainingPoints)
        setSelectedId(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedId, points, activeTabId])

  // Log points whenever they change
  useEffect(() => {
    console.log(points)
  }, [points])

  // Get canvas coordinates from mouse event
  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }

    const rect = canvas.getBoundingClientRect()
    const mouseX = e.clientX - rect.left
    const mouseY = e.clientY - rect.top

    // Scale to canvas internal resolution
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height

    const x = mouseX * scaleX
    const y = mouseY * scaleY

    // Undo the view rotation so coordinates are in unrotated field-pixel space
    const rad = (fieldRotation * Math.PI) / 180
    const c = canvas.width / 2
    const dx = x - c
    const dy = y - c
    return {
      x: c + dx * Math.cos(rad) + dy * Math.sin(rad),
      y: c - dx * Math.sin(rad) + dy * Math.cos(rad)
    }
  }

  // Convert pixel coordinates to field coordinates (144x144 inch field, centered at 0,0)
  const pixelToFieldCoords = (pixelX: number, pixelY: number) => {
    if (!image) return { fieldX: 0, fieldY: 0 }

    // Image is 2000x2000 pixels, but field area is 1932x1932 pixels (wall padding of 34px on each side)
    // The 1932x1932 field represents a 144x144 inch field
    const fieldPixelSize = 1932
    const fieldInchSize = 144
    const wallPadding = (image.width - fieldPixelSize) / 2

    const centerX = wallPadding + fieldPixelSize / 2
    const centerY = wallPadding + fieldPixelSize / 2
    const pixelsPerInch = fieldPixelSize / fieldInchSize

    const fieldX = (pixelX - centerX) / pixelsPerInch
    const fieldY = (centerY - pixelY) / pixelsPerInch // Invert Y because canvas Y increases downward

    return { fieldX, fieldY }
  }

  // Convert field coordinates back to pixel coordinates
  const fieldToPixelCoords = (fieldX: number, fieldY: number) => {
    if (!image) return { x: 0, y: 0 }

    // Image is 2000x2000 pixels, but field area is 1932x1932 pixels (wall padding of 34px on each side)
    // The 1932x1932 field represents a 144x144 inch field
    const fieldPixelSize = 1932
    const fieldInchSize = 144
    const wallPadding = (image.width - fieldPixelSize) / 2

    const centerX = wallPadding + fieldPixelSize / 2
    const centerY = wallPadding + fieldPixelSize / 2
    const pixelsPerInch = fieldPixelSize / fieldInchSize

    const x = fieldX * pixelsPerInch + centerX
    const y = centerY - fieldY * pixelsPerInch

    return { x, y }
  }

  // Update selected point's field coordinates
  const updateSelectedPointFieldCoords = (fieldX: number, fieldY: number) => {
    if (selectedId === null) return

    const { x, y } = fieldToPixelCoords(fieldX, fieldY)
    setPoints(points.map(p =>
      p.id === selectedId ? { ...p, x, y, fieldX, fieldY, theta: p.theta } : p
    ))
  }

  // Arrow keys nudge the selected point 1in in the direction pressed, as seen on screen (so it respects field rotation)
  useEffect(() => {
    const screenDirections: Record<string, { x: number; y: number }> = {
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 }
    }

    const handleArrowKey = (e: KeyboardEvent) => {
      const dir = screenDirections[e.key]
      if (!dir || selectedId === null || e.metaKey || e.ctrlKey || e.altKey) return

      // Leave arrows alone while typing in or adjusting a form control
      const active = document.activeElement as HTMLElement | null
      if (active && (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable)) return

      const point = points.find(p => p.id === selectedId)
      if (!point) return
      e.preventDefault()

      // Screen direction -> field-pixel direction (undo the view rotation), then pixel y -> field y (flipped)
      const rad = (fieldRotation * Math.PI) / 180
      const pixelDx = Math.round(dir.x * Math.cos(rad) + dir.y * Math.sin(rad))
      const pixelDy = Math.round(-dir.x * Math.sin(rad) + dir.y * Math.cos(rad))
      const round1 = (v: number) => Math.round(v * 10) / 10
      updateSelectedPointFieldCoords(round1(point.fieldX + pixelDx), round1(point.fieldY - pixelDy))
    }

    window.addEventListener('keydown', handleArrowKey)
    return () => window.removeEventListener('keydown', handleArrowKey)
  }, [selectedId, points, fieldRotation, activeTabId])

  // Get robot position and rotation along the path
  const getRobotPositionAndRotation = (progress: number) => {
    if (points.length === 0) return null

    if (points.length === 1) {
      return {
        x: points[0].x,
        y: points[0].y,
        rotation: (points[0].theta - 90) * (Math.PI / 180)
      }
    }

    // Calculate total path length
    let totalLength = 0
    const segmentLengths: number[] = []

    for (let i = 0; i < points.length - 1; i++) {
      const dx = points[i + 1].x - points[i].x
      const dy = points[i + 1].y - points[i].y
      const length = Math.sqrt(dx * dx + dy * dy)
      segmentLengths.push(length)
      totalLength += length
    }

    if (totalLength === 0) return null

    // Find position at progress (0 to 1)
    const targetDistance = totalLength * progress
    let currentDistance = 0

    for (let i = 0; i < segmentLengths.length; i++) {
      if (currentDistance + segmentLengths[i] >= targetDistance) {
        const segmentProgress = (targetDistance - currentDistance) / segmentLengths[i]
        const x = points[i].x + (points[i + 1].x - points[i].x) * segmentProgress
        const y = points[i].y + (points[i + 1].y - points[i].y) * segmentProgress

        // Calculate rotation (direction towards next point)
        const dx = points[i + 1].x - points[i].x
        const dy = points[i + 1].y - points[i].y
        const rotation = Math.atan2(dy, dx)

        return { x, y, rotation }
      }
      currentDistance += segmentLengths[i]
    }

    // At the end, use the last point's theta (converted from degrees to radians)
    // theta: 0=up, 90=right, 180=down, 270=left
    // In canvas: atan2(dy, dx) gives 0=right, π/2=down, ±π=left, -π/2=up
    // conversion: rotation = (theta - 90) * PI / 180
    const thetaDeg = points[points.length - 1].theta
    const rotation = (thetaDeg - 90) * (Math.PI / 180)
    return { x: points[points.length - 1].x, y: points[points.length - 1].y, rotation }
  }

  // Find closest point on path to mouse position
  const getClosestPointOnPath = (mouseX: number, mouseY: number) => {
    if (points.length < 2) return null

    let closestPoint = null
    let closestDistance = Infinity
    let closestProgress = 0

    // Check each segment
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i]
      const p2 = points[i + 1]

      // Find closest point on line segment
      const dx = p2.x - p1.x
      const dy = p2.y - p1.y
      const lenSq = dx * dx + dy * dy

      let t = ((mouseX - p1.x) * dx + (mouseY - p1.y) * dy) / lenSq
      t = Math.max(0, Math.min(1, t))

      const closestX = p1.x + t * dx
      const closestY = p1.y + t * dy

      const distance = Math.hypot(mouseX - closestX, mouseY - closestY)

      if (distance < closestDistance) {
        closestDistance = distance
        closestPoint = { x: closestX, y: closestY }

        // Calculate progress along entire path
        let pathDistance = 0
        for (let j = 0; j < i; j++) {
          const segDx = points[j + 1].x - points[j].x
          const segDy = points[j + 1].y - points[j].y
          pathDistance += Math.sqrt(segDx * segDx + segDy * segDy)
        }
        pathDistance += t * Math.sqrt(lenSq)

        let totalDistance = 0
        for (let j = 0; j < points.length - 1; j++) {
          const segDx = points[j + 1].x - points[j].x
          const segDy = points[j + 1].y - points[j].y
          totalDistance += Math.sqrt(segDx * segDx + segDy * segDy)
        }

        closestProgress = totalDistance > 0 ? pathDistance / totalDistance : 0
      }
    }

    return closestDistance < 50 ? { point: closestPoint, progress: closestProgress } : null
  }

  // Handle canvas click
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e)

    // Check if clicking on existing point
    const clickedPoint = points.find(
      p => Math.hypot(p.x - x, p.y - y) < POINT_RADIUS
    )

    if (clickedPoint) {
      setSelectedId(clickedPoint.id)
    } else {
      const { fieldX, fieldY } = pixelToFieldCoords(x, y)

      // Snap to the nearest inch when Snap is on, otherwise round to 0.1in
      const fieldXR = snapToWholeInch ? Math.round(fieldX) : Math.round(fieldX * 10) / 10
      const fieldYR = snapToWholeInch ? Math.round(fieldY) : Math.round(fieldY * 10) / 10

      // Convert back to pixel coordinates so the point is drawn exactly at the rounded field coords
      const { x: px, y: py } = fieldToPixelCoords(fieldXR, fieldYR)

      const newPoint: Point = {
        x: px,
        y: py,
        fieldX: fieldXR,
        fieldY: fieldYR,
        id: nextId,
        theta: 0,
        timeout: points.length === 0 ? 0 : 1000,
        speed: 127,
        forwards: true
      }
      setPoints([...points, newPoint])
      setNextId(nextId + 1)
      setSelectedId(nextId)
      // focus the canvas so keyboard actions like Delete/Backspace only apply when canvas is focused
      if (canvasRef.current && typeof (canvasRef.current as HTMLCanvasElement).focus === 'function') {
        (canvasRef.current as HTMLCanvasElement).focus()
      }
    }
  }

  // Handle mouse down for dragging
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e)

    const clickedPoint = points.find(
      p => Math.hypot(p.x - x, p.y - y) < POINT_RADIUS
    )

    if (clickedPoint) {
      setDraggingId(clickedPoint.id)
    }
  }

  // Handle mouse move for dragging and hover detection
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e)

    const hoverField = pixelToFieldCoords(x, y)
    setMouseFieldPos({ x: hoverField.fieldX, y: hoverField.fieldY })

    // Check for hover on points
    const hoveredPoint = points.find(
      p => Math.hypot(p.x - x, p.y - y) < POINT_RADIUS
    )
    setHoveredId(hoveredPoint?.id ?? null)

    // Check for hover on path
    const pathHover = getClosestPointOnPath(x, y)
    setHoveredPathProgress(pathHover?.progress ?? null)
    if (pathHover?.progress !== null && pathHover?.progress !== undefined) {
      setLastHoveredProgress(pathHover.progress)
    }

    if (draggingId === null) return

    const { fieldX, fieldY } = pixelToFieldCoords(x, y)
    const fieldXRounded = snapToWholeInch
      ? Math.round(fieldX)
      : Math.round(fieldX * 10) / 10
    const fieldYRounded = snapToWholeInch
      ? Math.round(fieldY)
      : Math.round(fieldY * 10) / 10
    const snappedPixelCoords = snapToWholeInch
      ? fieldToPixelCoords(fieldXRounded, fieldYRounded)
      : { x, y }
    setPoints(points.map(p =>
      p.id === draggingId
        ? { ...p, x: snappedPixelCoords.x, y: snappedPixelCoords.y, fieldX: fieldXRounded, fieldY: fieldYRounded, theta: p.theta }
        : p
    ))
  }

  // Handle mouse up for dragging
  const handleMouseUp = () => {
    setDraggingId(null)
  }

  // Handle mouse leave
  const handleMouseLeave = () => {
    setMouseFieldPos(null)
    setHoveredId(null)
    setHoveredPathProgress(null)
    setDraggingId(null)
  }

  const selectedPoint = selectedId !== null ? points.find(p => p.id === selectedId) : undefined

  // copy selected point code


  return (
    <>
      <Analytics />
      <div id="app">
        <div id="topnav">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <img src="/logo.svg" alt="Logo" style={{ height: '1.5rem' }} />
            <h3>VEX V5RC Route Builder</h3>
          </div>
          <button
            onClick={() => {
              const dataStr = JSON.stringify({ name: activeTab.name, rotation: fieldRotation, points, ...(activeTab.code ? { code: activeTab.code } : {}) }, null, 2)
              const dataBlob = new Blob([dataStr], { type: 'application/json' })
              const url = URL.createObjectURL(dataBlob)
              const link = document.createElement('a')
              link.href = url
              const now = new Date()
              const dateStr = now.toISOString().split('T')[0].replace(/-/g, '')
              link.download = `${dateStr}-v5rc-route.json`
              document.body.appendChild(link)
              link.click()
              document.body.removeChild(link)
              URL.revokeObjectURL(url)
            }}
            style={{
              marginLeft: 'auto',
            }}
          >
            Download Route as JSON
          </button>
          <input
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            id="route-import-input"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                const reader = new FileReader()
                reader.onload = (event) => {
                  try {
                    // Files are { name, rotation, points }; older exports are a bare array of points
                    const data = JSON.parse(event.target?.result as string)
                    const importedPoints = Array.isArray(data) ? data : data?.points
                    if (Array.isArray(importedPoints)) {
                      const fileName = file.name.replace(/\.json$/i, '')
                      const name = !Array.isArray(data) && typeof data?.name === 'string' && data.name.trim() !== ''
                        ? data.name.trim()
                        : fileName
                      // Import into its own tab so the current auton isn't overwritten
                      addTab(
                        name,
                        importedPoints.map((point: Point, index: number) => (
                          index === 0 ? { ...point, timeout: 0 } : point
                        )),
                        normalizeRotation(Array.isArray(data) ? 0 : data?.rotation),
                        Array.isArray(data) ? undefined : normalizeCode(data?.code)
                      )
                    }
                  } catch (err) {
                    alert('Failed to parse JSON file')
                  }
                }
                reader.readAsText(file)
                e.target.value = ''
              }
            }}
          />
          <button
            onClick={() => {
              document.getElementById('route-import-input')?.click()
            }}
            style={{
              marginLeft: '0.5rem',
            }}
          >
            Import Route from JSON
          </button>
        </div>
        <div id="tabbar" role="tablist" aria-label="Autons">
          {tabs.map(tab => (
            <div
              key={tab.id}
              role="tab"
              aria-selected={tab.id === activeTabId}
              className={[
                'tab',
                tab.id === activeTabId ? 'active' : '',
                dragTabId === tab.id ? 'dragging' : '',
                dragTabId !== null && dragOverTabId === tab.id && dragTabId !== tab.id
                  ? (tabs.findIndex(t => t.id === dragTabId) > tabs.findIndex(t => t.id === tab.id) ? 'drop-before' : 'drop-after')
                  : ''
              ].filter(Boolean).join(' ')}
              draggable={editingTabId !== tab.id}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', tab.id)
                setDragTabId(tab.id)
              }}
              onDragOver={(e) => {
                if (dragTabId === null) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dragOverTabId !== tab.id) setDragOverTabId(tab.id)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragTabId !== null) reorderTab(dragTabId, tab.id)
                endTabDrag()
              }}
              onDragEnd={endTabDrag}
              onClick={() => switchTab(tab.id)}
              onDoubleClick={() => {
                setEditingTabId(tab.id)
                setEditingTabName(tab.name)
              }}
              title="Drag to reorder, double-click to rename"
            >
              {editingTabId === tab.id ? (
                <input
                  autoFocus
                  value={editingTabName}
                  onChange={(e) => setEditingTabName(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onBlur={commitTabRename}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTabRename()
                    if (e.key === 'Escape') setEditingTabId(null)
                  }}
                />
              ) : (
                <span className="tab-name">{tab.name}</span>
              )}
              <div className="tab-actions">
                <button
                  className="tab-action"
                  aria-label={`Duplicate ${tab.name}`}
                  title="Duplicate auton"
                  onClick={(e) => {
                    e.stopPropagation()
                    duplicateTab(tab.id)
                  }}
                >
                  <Copy size={14} />
                </button>
                {tabs.length > 1 && (
                  <button
                    className="tab-action"
                    aria-label={`Delete ${tab.name}`}
                    title="Delete auton"
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTab(tab.id)
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
          <button className="tab-add" aria-label="New auton" title="New auton" onClick={() => addTab()}>
            <Plus size={16} />
          </button>
        </div>
        <div id="main" className={isResizing ? 'resizing' : ''}>


          <div
            className="side-panel"
            id="left-panel"
            style={leftCollapsed ? { display: 'none' } : { width: leftWidth }}
          >

            <div className="container" id="point-list">
              <h3>Points</h3>
              <div>
                {points.map((point, index) => (
                  <div
                    key={point.id}
                    className={[
                      'point-item',
                      selectedId === point.id ? 'selected' : '',
                      dragIndex === index ? 'dragging' : '',
                      dragIndex !== null && dragOverIndex === index && dragIndex !== index
                        ? (dragIndex > index ? 'drop-above' : 'drop-below')
                        : ''
                    ].join(' ')}
                    onClick={() => setSelectedId(point.id)}
                    style={{ cursor: 'pointer' }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(index))
                      setDragIndex(index)
                    }}
                    onDragOver={(e) => {
                      if (dragIndex === null) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      if (dragOverIndex !== index) setDragOverIndex(index)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (dragIndex !== null) reorderPoint(dragIndex, index)
                      endPointDrag()
                    }}
                    onDragEnd={endPointDrag}
                  >
                    <GripVertical size={14} className="point-grip" />
                    <span><strong>{index}.</strong></span>
                    <span>{Math.round(point.fieldX * 10) / 10}</span>
                    <span>{Math.round(point.fieldY * 10) / 10}</span>
                    <span>{Math.round(getEffectiveTheta(index) * 10) / 10}°</span>
                    <span>{point.timeout}ms</span>
                    <span>{point.forwards ? "Forwards" : "Backwards"}</span>
                    <span>Speed: {point.speed} ({(point.speed / 127 * maxSpeed).toFixed(1)} in/s)</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="container" id="code-preview">
              <div className="code-header">
                <h3>Code</h3>
                {codeIsCustomized && (
                  <button className="code-reset" onClick={() => setCode(undefined)} title="Discard your edits and regenerate the code from the route">
                    <RotateCcw size={14} /> Reset
                  </button>
                )}
              </div>
              <div className="code-editor">
                <pre className="code-backdrop" aria-hidden="true">
                  {codeLines.map((line, i) => {
                    const pointId = pointIdFromKey(line.key)
                    const isHighlighted = pointId !== null && pointId === selectedId && !line.key?.endsWith(':gap')
                    return (
                      <span key={i} className={isHighlighted ? 'code-line highlighted' : 'code-line'}>
                        {line.text}
                      </span>
                    )
                  })}
                </pre>
                <textarea
                  ref={codeEditorRef}
                  className="code-input"
                  value={codeText(codeLines)}
                  onChange={handleCodeChange}
                  onClick={(e) => selectPointAtCaret(e.currentTarget)}
                  onKeyUp={(e) => {
                    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) selectPointAtCaret(e.currentTarget)
                  }}
                  spellCheck={false}
                  wrap="off"
                  aria-label="Autonomous code"
                />
              </div>
            </div>
          </div>

          <div
            className={`resizer ${leftCollapsed ? 'collapsed' : ''}`}
            onPointerDown={(e) => startResize(e, 'left')}
          >
          </div>

          <div className="container" id="field">
            <PanelToggle side="left" collapsed={leftCollapsed} onToggle={() => setLeftCollapsed(!leftCollapsed)} />
            <PanelToggle side="right" collapsed={rightCollapsed} onToggle={() => setRightCollapsed(!rightCollapsed)} />
            <canvas
              ref={canvasRef}
              tabIndex={0}
              onClick={handleCanvasClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseLeave}
              style={{ cursor: draggingId !== null ? 'grabbing' : hoveredId !== null ? 'grab' : 'crosshair' }}
              aria-label="VEX field canvas"
            />
            <div className="mouse-coords">
              {mouseFieldPos
                ? `X ${mouseFieldPos.x.toFixed(1)}  Y ${mouseFieldPos.y.toFixed(1)}`
                : 'X —  Y —'}
            </div>
          </div>

          <div
            className={`resizer ${rightCollapsed ? 'collapsed' : ''}`}
            onPointerDown={(e) => startResize(e, 'right')}
          >
          </div>

          <div
            className="side-panel"
            id="right-panel"
            style={rightCollapsed ? { display: 'none' } : { width: rightWidth }}
          >

            <div id="configuration" className='container'>
              <h3>Configuration</h3>

              <SelectInput
                label="Field"
                value={fieldImageSrc}
                onChange={setFieldImageSrc}
                options={[
                  { value: "override_skills", label: "VEX V5RC Override Skills" },
                  { value: "override_h2h", label: "VEX V5RC Override H2H" },
                  // { value: "skills", label: "Vex V5RC Push Back Skills" }
                ]}
              />

              <div className="range-setting">
                <label htmlFor="max-speed">Bot Speed: {maxSpeed.toFixed(1)} in/s</label>
                <input
                  id="max-speed"
                  type="range"
                  min="0.1"
                  max="100"
                  step="0.1"
                  value={maxSpeed}
                  onChange={(e) => setMaxSpeed(parseFloat(e.target.value))}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem' }}>

                <NumberInput
                  label="Bot Length (in)"
                  value={botLength}
                  onChange={setBotLength}
                  min={1}
                  step={0.5}
                />
                <NumberInput
                  label="Bot Width (in)"
                  value={botWidth}
                  onChange={setBotWidth}
                  min={1}
                  step={0.5}
                />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexDirection: 'column' }}>



                <Checkbox
                  label="Show Bot"
                  checked={showBot}
                  icon={Bot}

                  onChange={(checked) => setShowBot(checked)}
                />
                <Checkbox
                  label="Show Lines"
                  checked={showLines}
                  icon={Spline}
                  onChange={(checked) => setShowLines(checked)}
                />
                <Checkbox
                  label="Show Arrows"
                  icon={ArrowBigRight}
                  checked={showArrows}
                  onChange={(checked) => setShowArrows(checked)}
                />
                <Checkbox
                  label="Show Guide Coordinates"
                  icon={Globe}
                  checked={showGuideCoordinates}
                  onChange={(checked) => setShowGuideCoordinates(checked)}
                />
                <Checkbox
                  label="Snap"
                  icon={Magnet}
                  checked={snapToWholeInch}
                  onChange={(checked) => setSnapToWholeInch(checked)}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <IconButton
                  onClick={() => {
                    setPoints(points.map(p => ({
                      ...p,
                      fieldY: -p.fieldY,
                      y: -p.y + (image ? image.height : 0)
                    })))
                  }}
                  icon={FlipHorizontal}
                  text="Flip X"
                />
                <IconButton
                  onClick={() => {
                    setPoints(points.map(p => ({
                      ...p,
                      fieldX: -p.fieldX,
                      x: -p.x + (image ? image.width : 0)
                    })))
                  }}
                  icon={FlipVertical}
                  text="Flip Y"
                />
                <IconButton
                  onClick={() => setFieldRotation((fieldRotation + 90) % 360)}
                  icon={RotateCw}
                  text="Rotate Field"
                />
              </div>
            </div>
            <div className="container" id="edit">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3>Edit Point {selectedId !== null ? points.findIndex(p => p.id === selectedId) : ''}</h3>
                {
                  selectedId !== null && (
                    <div
                      style={{
                        marginLeft: "auto",
                        display: "flex",
                        gap: "0.5rem"
                      }}
                    >
                      <IconButton

                        onClick={() => {
                          const index = points.findIndex(p => p.id === selectedId);
                          setSelectedId(index > 0 ? index - 1 : points.length - 1);
                        }}
                        icon={ArrowLeft}
                        text=""
                      />

                      <IconButton
                        onClick={() => {
                          const index = points.findIndex(p => p.id === selectedId);
                          setSelectedId(index < points.length - 1 ? index + 1 : 0);
                        }}
                        icon={ArrowRight}
                        text=""
                      />
                    </div>
                  )
                }








              </div>
              {selectedPoint && (
                <>
                  <div style={{ display: 'flex', gap: '1rem' }}>
                    <NumberInput
                      label="X (in)"
                      value={selectedPoint.fieldX}
                      onChange={(v) => updateSelectedPointFieldCoords(v, selectedPoint.fieldY)}
                      step={1}
                      min={-72}
                    />
                    <NumberInput
                      label="Y (in)"
                      value={selectedPoint.fieldY}
                      onChange={(v) => updateSelectedPointFieldCoords(selectedPoint.fieldX, v)}
                      min={-72}
                      step={1}
                    />


                  </div>

                  <div style={{ display: 'flex', gap: '1rem' }}>

                    <NumberInput
                      label="θ (°)"
                      value={Math.round(getEffectiveTheta(points.findIndex(p => p.id === selectedId)))}
                      onChange={(v) => {
                        const isLastPoint = selectedId !== null && selectedId === points[points.length - 1].id
                        if (isLastPoint) {
                          setPoints(points.map(p =>
                            p.id === selectedId ? { ...p, theta: v } : p
                          ))
                        }
                      }}
                      min={0}
                      max={360}
                      step={5}
                      disableButtons={selectedId !== null && selectedId !== points[points.length - 1].id}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '1rem' }}>
                    <NumberInput
                      label="Timeout (ms)"
                      value={selectedPoint.timeout}
                      onChange={(v) => setPoints(points.map(p => p.id === selectedId ? { ...p, timeout: v } : p))}
                      min={0}
                      step={100}
                    />
                    <NumberInput
                      label={`Speed (1-127, ${(selectedPoint.speed / 127 * maxSpeed).toFixed(1)} in/s)`}
                      value={selectedPoint.speed}
                      onChange={(v) => setPoints(points.map(p => p.id === selectedId ? { ...p, speed: v } : p))}
                      min={1}
                      max={127}
                      step={5}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0rem' }}>
                    Direction
                    <div style={{ display: 'flex', gap: '0.5rem' }}>

                      <button
                        className={selectedPoint.forwards ? '' : 'selected'}
                        disabled={!selectedPoint.forwards}
                        onClick={() => setPoints(points.map(p => p.id === selectedId ? { ...p, forwards: false } : p))}
                      >
                        Backwards
                      </button>

                      <button
                        className={selectedPoint.forwards ? 'selected' : ''}
                        disabled={selectedPoint.forwards}
                        onClick={() => setPoints(points.map(p => p.id === selectedId ? { ...p, forwards: true } : p))}
                      >
                        Forwards
                      </button>

                    </div>

                  </div>

                </>
              )}
            </div>
            <div id="path-control" className='container'>
              <h3>Route</h3>
              <div>Total Time: {(getTotalRouteTime() / 1000).toFixed(2)}s</div>
              <div>Stopwatch: {formatStopwatch(stopwatchMs)}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                Progress: {(() => {
                  const totalTime = getTotalSimulationDuration()
                  return `${(totalTime > 0 ? (stopwatchMs / totalTime) * 100 : 0).toFixed(0)}%`
                })()}
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={(() => {
                    const totalTime = getTotalSimulationDuration()
                    return totalTime > 0 ? (stopwatchMs / totalTime) * 100 : 0
                  })()}
                  onChange={(e) => {
                    const progress = parseFloat(e.target.value) / 100
                    const totalTime = getTotalSimulationDuration()
                    const elapsedMs = totalTime * progress
                    setIsRunning(false)
                    setStopwatchMs(elapsedMs)
                    setRobotProgress(getProgressFromElapsedTime(elapsedMs))
                  }}
                  step="1"
                  style={{ width: '100%' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', alignItems: 'end' }}>
                <button
                  onClick={() => {
                    if (!isRunning) {
                      // If at end, reset to start when running
                      if (stopwatchMs >= getTotalSimulationDuration()) {
                        setRobotProgress(0)
                        setStopwatchMs(0)
                      }
                      setIsRunning(true)
                      setShowBot(true)
                    } else {
                      setIsRunning(false)
                    }
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  {isRunning ? <Pause size={18} style={{ pointerEvents: 'none' }} /> : <Play size={18} style={{ pointerEvents: 'none' }} />}
                  {isRunning ? 'Pause' : 'Run'}
                </button>
              </div>
              {/* 
              <div style={{ marginTop: '0.5rem' }}>
              Total Time: 
                {(() => {
                  const totalMs = getTotalSimulationDuration()
                  const totalSeconds = totalMs / 1000
                  return ` ${totalSeconds.toFixed(1)}s`
                })()}
              </div> */}

            </div>

          </div>

        </div>
        <div id="footer">
          <div> &copy; 2026 </div>
        </div>
      </div>
    </>
  )
}

export default App
