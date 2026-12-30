# Shrub website

The website for developers looking to use [shrub](https://github.com/jjvainav/shrub), at https://jjvainav.github.io/shrub/. It is a shrub app itself, built with [Vite](https://vite.dev).

## Run it locally

Install the repository's packages once with `yarn install`, from the root. Then start the site:

```bash
yarn workspace @shrub/website start
```

Open the address it prints. A change to the site shows right away. After a change to a shrub package, start the site again.

## Use another shrub package

Add the package to these files, next to the ones already there:

- `dependencies` in `package.json`
- `references` in `tsconfig.json`, so it is built before the site
- `optimizeDeps.include` in `vite.config.mts`, so the local server can load it

## Publish it

A merge to `master` publishes the site to GitHub Pages.
