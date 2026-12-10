# frontend

This template should help get you started developing with Vue 3 in Vite.

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Vue (Official)](https://marketplace.visualstudio.com/items?itemName=Vue.volar) (and disable Vetur).

## Recommended Browser Setup

- Chromium-based browsers (Chrome, Edge, Brave, etc.):
    - [Vue.js devtools](https://chromewebstore.google.com/detail/vuejs-devtools/nhdogjmejiglipccpnnnanhbledajbpd)
    - [Turn on Custom Object Formatter in Chrome DevTools](http://bit.ly/object-formatters)
- Firefox:
    - [Vue.js devtools](https://addons.mozilla.org/en-US/firefox/addon/vue-js-devtools/)
    - [Turn on Custom Object Formatter in Firefox DevTools](https://fxdx.dev/firefox-devtools-custom-object-formatters/)

## Type Support for `.vue` Imports in TS

TypeScript cannot handle type information for `.vue` imports by default, so we replace the `tsc` CLI with `vue-tsc` for type checking. In editors, we need [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar) to make the TypeScript language service aware of `.vue` types.

## Customize configuration

See [Vite Configuration Reference](https://vite.dev/config/).

## Project Setup

```sh
npm install
```

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Type-Check, Compile and Minify for Production

```sh
npm run build
```

### Run Unit Tests with [Vitest](https://vitest.dev/)

```sh
npm run test:unit
```

### Run End-to-End Tests with [Playwright](https://playwright.dev)

The pre-commit hook uses `lint-staged` to check formatting and lint only staged
files. Run `bun run check` from the repository root for repository-wide
formatting, types, lint, unit/script tests and builds. When gameplay or UI
behavior changes, run the affected browser scenarios manually. Browser runs use
headless Chromium by default. Documentation and formatting changes do not
require them.

```sh
# Run the affected scenario
bun run test:e2e -- e2e/social-exchange.spec.ts
# Run the full standard Chromium suite manually
bun run test:e2e
# Run the full repository checks and standard Chromium suite
bun run check:full
```

Run the other suites manually from the repository root.

| Command                      | Scenarios                                         |
| ---------------------------- | ------------------------------------------------- |
| `bun run test:e2e:firefox`   | Standard game scenarios in Firefox                |
| `bun run test:e2e:webkit`    | Standard game scenarios in WebKit                 |
| `bun run test:e2e:graves`    | Grave lifecycle on desktop and mobile             |
| `bun run test:e2e:storybook` | Storybook visual checks                           |
| `bun run test:e2e:engine`    | Excalibur rendering, loading and audio            |
| `bun run test:e2e:debug`     | Proving ground scenarios in headless Chromium     |
| `bun run test:e2e:all`       | All three browsers, grave lifecycle and Storybook |

Standard game suites start a fresh backend on port `3500` and frontend on `5500`. Set `E2E_BACKEND_PORT` and `E2E_FRONTEND_PORT` to change those ports. Grave suites use the next port for each and write separate `graves-desktop` and `graves-mobile` artifacts. To run one viewport at a time, use `bun run --cwd apps/frontend test:e2e:graves:desktop` or `bun run --cwd apps/frontend test:e2e:graves:mobile`.

For debug runs, set `RATATA_DEBUG_TEST_HOST` to the host's LAN IP when testing access from that address. Run `RATATA_DEBUG_CORPSES_ONLY=1 bun run test:e2e:debug` separately to check that the fat zombie corpse survives travel and the zombie returns if its heart is left in the corpse.

For a longer backend food economy simulation, run `RATATA_FULL_CITY_BALANCE=1 bun run test:backend -- tests/food-economy-balance.test.ts` from the repository root.

### Lint with [ESLint](https://eslint.org/)

```sh
npm run lint
```
