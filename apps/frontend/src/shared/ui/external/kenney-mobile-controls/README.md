# Kenney Mobile Controls

These components use eight unchanged PNGs from [Kenney Mobile Controls 1.0](https://kenney.nl/assets/mobile-controls), distributed under [CC0](LICENSE.txt). The circle, pad and nub come from `Sprites/Style C/Large (2×)`. The icons come from `Sprites/Icons/Large (2×)`, with `icon_jump` exposed as `chevrons`.

Import `KenneyMobileStick` and `KenneyMobileButton` from `@/shared/ui/external`. Bind input handlers on their roots. Set the width in CSS and override `--kenney-mobile-color`, `--kenney-mobile-surface` or `--kenney-mobile-accent` to change the theme.

- The stick renders a vector inside the unit disk. Positive X points right and positive Y points down.
- The native button uses `label` for its accessible name. The default slot replaces the icon and accepts non-interactive content.
- `active` controls visual feedback. Pass the appropriate native ARIA state separately for toggle buttons.
