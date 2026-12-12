export const trackMessages: Record<string, [string, string]> = {
  "track.height": ["轨道高度", "Track height"],
  "track.height.compact": ["紧凑", "Compact"],
  "track.height.normal": ["常规", "Normal"],
  "track.height.detailed": ["详细", "Detailed"],
  "track.volume": ["{0} 的音量（%）", "Volume of {0} (%)"],
  "track.macro": ["组合控件", "Macro"],
  "track.time": ["小节 · 秒", "Bar · Seconds"],
  "track.mode": ["编排视图", "Arrangement view"],
  "track.tracks": ["轨道", "Tracks"],
  "track.phrases": ["乐句", "Phrases"],
  "track.tracksHelp": ["移动或裁剪整段声音", "Move or trim clips"],
  "track.phrasesHelp": [
    "选中乐句来试听或重复。乐句按整段移动，小节吸附开关用于循环边界和轨道片段。要移动或裁剪整个片段，请切回轨道视图。",
    "Select a phrase to preview or repeat it. Phrases move in whole blocks. Bar snap applies to loop edges and clips. Switch to Tracks to move or trim a whole clip.",
  ],
  "track.snap": ["小节吸附", "Bar snap"],
  "track.snapHelp": [
    "移动或裁剪片段时对齐小节线，也可吸附到附近的片段边缘、标记或游标。方向键按小节移动，按住 Alt 暂停吸附，按住 Shift 微调。",
    "Snap clips to bars or nearby edges, markers and the cursor. Arrow keys move by bar. Hold Alt to bypass snapping or Shift for fine adjustments.",
  ],
  "track.selectHelp": [
    "按住 Ctrl 多选，按住 Shift 连选。点击空白处或按 Esc 取消选择。",
    "Ctrl-click to toggle a track or Shift-click to select a range. Click empty space or press Esc to clear.",
  ],
  "track.selectedTracks": ["所选轨道（{0}）", "Selected tracks ({0})"],
  "track.duplicateTracks": ["复制所选轨道", "Duplicate selected tracks"],
  "track.deleteTracks": ["删除所选轨道", "Delete selected tracks"],
};
