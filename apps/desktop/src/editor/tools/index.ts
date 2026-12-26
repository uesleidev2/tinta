import type { ToolId } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { FreehandTool } from './freehand.js';
import { GradientTool } from './gradient.js';
import { SelectTool } from './selection.js';
import { ShapeTool } from './shape.js';
import { FillTool, MagnifierTool, PickerTool } from './simple.js';
import { TextTool } from './text.js';
import type { Tool } from './tool.js';

export interface ToolSet extends Record<ToolId, Tool> {
  select: SelectTool;
  text: TextTool;
  shape: ShapeTool;
  gradient: GradientTool;
}

export function createTools(editor: Editor): ToolSet {
  return {
    select: new SelectTool(editor),
    pencil: new FreehandTool('pencil', editor),
    brush: new FreehandTool('brush', editor),
    eraser: new FreehandTool('eraser', editor),
    fill: new FillTool(editor),
    picker: new PickerTool(editor),
    magnifier: new MagnifierTool(editor),
    text: new TextTool(editor),
    shape: new ShapeTool(editor),
    gradient: new GradientTool(editor),
  };
}
