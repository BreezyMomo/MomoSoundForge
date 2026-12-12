export const PHRASE_BLOCK_MESSAGES = {
  "phraseBlock.empty": ["这里没有可移动的音符。", "This position has no notes to move."],
  "phraseBlock.same": ["请选择另一个空位。", "Choose a different empty position."],
  "phraseBlock.occupied": ["目标位置已有音符或延音。请选择空位。", "The destination contains notes or a held note. Choose an empty position."],
  "phraseBlock.trimmed": ["操作会越过裁剪边界。请先调整播放范围，或双击编辑音符。", "This would cross a trimmed edge. Adjust the playback range or double-click to edit notes."],
  "phraseBlock.loop": ["片段正在循环。请先关闭片段循环，或双击编辑原音符。", "This clip repeats. Turn off clip looping or double-click to edit the original notes."],
  "phraseBlock.reverse": ["片段正在倒放。请先关闭倒放，或双击编辑原音符。", "This clip plays backwards. Turn off reverse playback or double-click to edit the original notes."],
  "phraseBlock.group": ["组合改变了播放时间或范围。请双击编辑原音符。", "The group changes playback timing or range. Double-click to edit the original notes."],
  "phraseBlock.controlled": ["组合控件正在调整起点。请双击编辑音符。", "A macro controls the start time. Double-click to edit notes."],
  "phraseBlock.before": ["目标位置早于组合起点。请选择后面的空位。", "The destination starts before the group. Choose a later position."],
  "phraseBlock.limit": ["复制后会超过音符数量上限。请先减少音符。", "Copying would exceed the note limit. Remove some notes first."],
  "phraseBlock.range": ["乐句超出可编辑范围。请重新选择位置。", "The phrase lies outside the editable range. Choose another position."],
} satisfies Record<string, [string, string]>;
