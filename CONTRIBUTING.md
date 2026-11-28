# Contributing to Snapse

Thanks for your interest in contributing! This document describes how to report issues, propose changes, and get a pull request merged.

Snapse aims to reduce the complexity and effort of building web applications by providing a straightforward mapping from state to DOM.

## Code of conduct

Behave respectfully. The [Contributor Covenant](https://www.contributor-covenant.org/version/3/0/) is a good reference.

## Reporting bugs

Open an issue at <https://github.com/snapsejs/snapse/issues>.

A *great* bug report contains a failing test case. Tests need not strictly follow any specific style, but should preferably be only a few lines of code, and should take very little time to run.

A *good* bug report includes:
- What you expected to happen (after checking the relevant documentation) and what actually happened
- The Snapse version, browser/Node version, and operating system (if relevant)

## Suggesting features

Snapse is a small, focused library and the plan is to keep it that way. Suggestions are always welcome, but before spending time suggesting major additions, please open an issue discussing your idea. See the [Roadmap](#roadmap).

## Roadmap

Snapse is currently a pre-release library with zero real-world usage. At this point, the most valued contributions would be:
- Bug reports
- Documentation suggestions
- API ergonomics suggestions that you have arrived at after building something with Snapse
- Optimizations
- Clear local code improvements (but probably not extensive changes, see below)

If there is interest in Snapse, the following might be next steps:
- A Chrome plugin to help inspect Snapse states and connections to the DOM
- A tool to help AI assistants such as Claude inspect Snapse applications
- A component library, which would not be an official part of Snapse
- Tutorials for using Snapse (official, or independent)
- Guides for integrating Snapse with server solutions for various use cases

The following contributions are less desired:
- Extensive changes focusing on style or other opinions
- Feature additions that do not clearly need to be part of Snapse itself

## Development setup

Requirements: Node.js 18 or later (CI runs on Node 24).

```sh
git clone https://github.com/snapsejs/snapse.git
cd snapse
npm ci
```

Useful scripts:

| Command                | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `npm run dev`          | Start the Vite dev server                                 |
| `npm test`             | Run the test suite in watch mode                          |
| `npm run test:run`     | Run the test suite once                                   |
| `npm run lint`         | Type-check and lint                                       |
| `npm run lintfix`      | Auto-fix lint issues                                      |
| `npm run build`        | Build the distributable bundles                           |
| `npm run build:readme` | Build README.md from template and examples                |
| `npm run coverage`     | Run the tests with coverage; fails below 100%             |
| `npm run stryker`      | Run mutation testing                                      |
| `npm run verify`       | Run everything CI runs (readme check, lint, tests, build) |

## Documentation

`README.md` is generated — do not edit it directly. Edit `docs/README.template.md` instead, and put runnable code snippets in the files under `examples/` (inside `//#region` blocks). Then regenerate:

```sh
npm run build:readme
```

`npm run check:readme` fails if `README.md` is out of date.

## Making changes

1. Fork the repository and create a branch from `master`.
2. Make your change, adding or updating tests where relevant.
3. Run `npm run verify` and make sure it passes.
4. Open a pull request with a clear description of the change and the motivation behind it.

## Coding style

Style is enforced by TypeScript and ESLint (`config/eslint.config.js`). Run `npm run lintfix` before committing.

## Pull request review

All CI checks must pass before a pull request can be merged. Test coverage must stay at 100% (`npm run coverage` fails otherwise), but that is not enough: any new edge cases introduced should have test cases. Mutation testing can be invoked with `npm run stryker` and can help in finding uncovered edge cases in your code, but be aware that it will typically also report false positives.

It's perfectly fine to open a draft pull request with an unfinished contribution. You can expect a response within a few days.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
