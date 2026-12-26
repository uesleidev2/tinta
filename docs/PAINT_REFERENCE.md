# Windows 11 Paint reference (measured)

Measured from Paint 11.2609.441.0 on Windows 11, 1920x1080 at 100% scale, light theme, pt-BR UI.
Coordinates from UI Automation bounding boxes; colors sampled from screenshots (Mica tints vary with wallpaper).

## Vertical structure
| Region | Height | Notes |
|---|---|---|
| Title bar | 29 px | icon + "Sem título - Paint", caption buttons |
| Menu row | 50 px | Arquivo / Editar / Exibir menus (40px tall items, 14px text), separator, Save, Share, separator, Undo, Redo (40x40 icon buttons, 20px icons). Right: What's new, account, settings |
| Ribbon (toolbar) | 137 px | groups separated by 1px vertical dividers, group label 12-13px centered at bottom (~y+120), card bg near white (#F6FAFC on Mica) |
| Workspace | rest | Mica bg (#ECF6F9 tint), canvas centered with 8 square resize handles (7x7, 1px dark border) |
| Status bar | ~48 px | pointer position, selection size, canvas size ("1152 × 648px"); right: fit to window, zoom combo (125x46, "100%"), zoom out, slider (163px), zoom in |

## Ribbon groups (x, width)
- **Seleção** (0, 83): large toggle 50x67 (icon 30px + chevron below).
- **Imagem** (83, 198): Crop 40x40, Remove background 40x40 (AI, not in Tinta), Rotate 67x40 split (icon + chevron), Flip 67x40, Resize & skew 40x40.
- **Ferramentas** (281, 171): 3x2 grid of 40x40 buttons, 20px icons: Pencil, Fill, Text / Eraser, Color picker, Magnifier.
- **Pincéis** (452, 81): large split button 50x67 with border when active.
- **Formas** (533, 362): gallery list 218x100 with 28x28 cells (7 columns, scrolls), then Outline 67x40, Fill 67x40, Size 45x61.
- **Cores** (907, 412): Color 1 (45x45, selected ring) above Color 2; palette 10x2 of 30x30 cells (circles ~20px) + a row of 10 empty custom slots; Edit colors 50x50 (color wheel).
- Copilot, Layers (not in Tinta v1).
- Toolbar options chevron bottom-right (27x26).

## Palette (row 1 then row 2)
`#000000 #7F7F7F #880015 #ED1C24 #FF7F27 #FFF200 #22B14C #00A2E8 #3F48CC #A349A4`
`#FFFFFF #C3C3C3 #B97A57 #FFAEC9 #FFC90E #EFE4B0 #B5E61D #99D9EA #7092BE #C8BFE7`

## Left side sliders
Two floating vertical slider panels at x=20 and x=80, 41x383, bg #F8F8F8, 1px border, rounded 4px:
Size (lines icon) and Opacity (drop icon). Track blue (#005FB8 accent) from thumb downward.

## Menus and flyouts
White (#F9F9F9) flyout, 8px radius, soft shadow, 1px border. Items ~36-40px tall, 20px icon column, 14px text,
shortcut right-aligned in gray, submenu chevron, separators full-width 1px. Keyboard focus = 2px dark rounded outline.
- Arquivo: Novo Ctrl+N, Abrir Ctrl+O, Importar para tela >, Recente >, Salvar Ctrl+S, Salvar como >, Salvar como projeto,
  Imprimir >, Compartilhar, Definir como tela de fundo >, Propriedades da imagem Ctrl+E, Sair.
- Editar: Recortar Ctrl+X, Copiar Ctrl+C, Colar Ctrl+V, Copiar camadas visíveis Ctrl+Shift+C.
- Exibir: Ampliar >, Réguas, Linhas de grade, ✓ Barra de status, ✓ Sempre mostrar a barra de ferramentas,
  Ocultar automaticamente, Tela inteira, Miniatura.
- Girar: 90° direita, 90° esquerda, 180°, personalizado.
- Contorno de forma: Sem contorno, Contorno sólido, Giz de cera, Marcador, Pincel para óleo, Lápis natural, Aquarela
  (each with a stroke sample on the right, active item has a 3px accent bar on the left).
- Pincéis: Pincel, Pincel caligráfico, Caneta caligráfica, Aerógrafo, Pincel a óleo, Giz de cera, Marcador, Lápis natural, Aquarela.

## Typography
Segoe UI Variable. Menu labels 14px regular (#1A1A1A), group labels 12px (#5F5F5F), status bar 12px.
