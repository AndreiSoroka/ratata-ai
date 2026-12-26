# Kenney Input Prompts Pixel

[Kenney Input Prompts Pixel 1.0](https://kenney.nl/assets/input-prompts-pixel) is distributed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The original [license](assets/License.txt) and unchanged [packed sheet](assets/tilemap_packed.png) come from `License.txt` and `Tilemap/tilemap_packed.png` in the official archive.

Import `KenneyInputPrompt` from `@/shared/ui/external` outside Shared. The component displays a key or symbol and leaves input handling to its parent.

```vue
<KenneyInputPrompt icon="F" :size="32" />
<KenneyInputPrompt icon="Esc" variant="dark" label="Escape" />
<KenneyInputPrompt icon="tile-0" label="" />
```

In **Shared/External/KenneyInputPrompt**, use **Default** to choose a key, light or dark artwork, cell size in CSS pixels and accessible name. **Keyboard** shows both sets of named keys. Wide keys span multiple cells. **Atlas** shows all 34 × 24 cells at native size. Hover over a cell to find its ID from `tile-0` to `tile-815`. Raw IDs use the original artwork regardless of the variant.

By default a key announces its name and a raw tile is decorative. Supply a localized `label` for a meaningful symbol. Use `label=""` when the surrounding control already includes the key in its accessible name.
