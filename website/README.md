# Shrub website

The website for developers looking to use [shrub](https://github.com/jjvainav/shrub), at https://jjvainav.github.io/shrub/. It is a shrub app itself, built with [Vite](https://vite.dev).

## Run it locally

Install the repository's packages once with `yarn install`, from the root. Then start the site:

```bash
yarn workspace @shrub/website start
```

Open the address it prints. A change to the site or to a shrub package shows right away.

## Use another shrub package

Add the package to these files, next to the ones already there:

- `dependencies` in `package.json`
- `references` in `tsconfig.json`, so its types are built before the site is checked

## Publish it

A merge to `master` publishes the site to GitHub Pages.
