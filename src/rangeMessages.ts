export const rangeMessages: Record<string, [string, string]> = {
  "range.export": ["导出范围", "Export range"],
  "range.full": ["完整作品", "Full work"],
  "range.loop": ["循环版", "Loop"],
  "range.seconds": ["{0} 秒", "{0} s"],
  "range.cycle": ["单圈 {0} 秒", "One loop · {0} s"],
  "range.firstBar": ["起始小节", "Start at bar"],
  "range.cycleBars": ["单圈小节数", "Bars per loop"],
  "range.applyBars": ["应用循环", "Apply loop"],
  "range.barsApplied": ["已应用", "Applied"],
  "range.positiveBars": ["起始小节和小节数都要填正整数。", "Enter whole numbers starting at 1."],
  "range.notEnoughBars": [
    "从这里起最多能放下 {0} 个完整小节。请提前起点或减少小节数。",
    "Only {0} full bars fit here. Start earlier or use fewer bars.",
  ],
  "range.overlapLimit": [
    "要保持单圈小节数，无法保留原来的 {0} 秒重叠。",
    "This many bars will not fit with the current {0} s overlap.",
  ],
  "range.applyShortOverlap": ["改为重叠 {0} 秒并应用", "Apply with {0} s overlap"],
  "range.applyWithoutOverlap": ["取消重叠并应用", "Apply without overlap"],
  "range.snapHint": [
    "拖动或按方向键按小节吸附，尾端会计入重叠。按住 Alt 暂停吸附，Shift 精调，Esc 取消拖动。",
    "Drag or use arrows to snap by bar, including the overlap at the end. Hold Alt to bypass, Shift to fine-tune or Esc to cancel.",
  ],
  "range.tailOutside": ["尾音超出 {0} 秒", "Tail extends {0} s past end"],
  "range.clipOutside": ["片段被截断 · 还差 {0} 秒", "Clip cut short · {0} s more needed"],
  "range.tailWarning": [
    "片段都在 {0} 秒内结束，仍有 {1} 秒尾音超出作品范围。",
    "All clips fit within {0} s. The last {1} s of decay falls outside the work.",
  ],
  "range.clipWarning": [
    "有片段超出 {0} 秒的作品范围。延长 {1} 秒可包含全部片段和尾音。",
    "Clips extend past {0} s. Add {1} s to include all clips and their tails.",
  ],
  "range.previewSeam": ["试听接缝", "Play seam"],
  "range.stopSeam": ["停止试听接缝", "Stop seam preview"],
  "range.seamHint": [
    "反复试听结尾接回开头的片段。",
    "Repeat the transition from the end to the start.",
  ],
  "range.overlap": [
    "选区 {0} 秒，首尾重叠 {1} 秒，实际单圈 {2} 秒。",
    "The {0} s selection overlaps by {1} s for a {2} s loop.",
  ],
  "range.exportDetails": ["导出设置说明", "About export settings"],
};
