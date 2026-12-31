# @shrub/react-router

Lets each [shrub](https://github.com/jjvainav/shrub) module add its own pages to a React app, using [React Router](https://reactrouter.com).

Use it with [@shrub/react](https://github.com/jjvainav/shrub/tree/master/packages/react), which renders the app. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install --save-exact @shrub/core @shrub/react @shrub/react-router react@19 react-dom@19 react-router@8
```

Keep the shrub packages at the same version as each other. Otherwise the app gets two copies of `@shrub/react`, and components can't find their services.

It works in the browser, and rendering on the server isn't supported. Install and build with Node 22.22 or later, which React Router needs.

In TypeScript, also install React's types:

```bash
npm install --save-dev @types/react@19 @types/react-dom@19
```

Set `moduleResolution` to `bundler` or `nodenext`, which React Router's types need, and `jsx` to `react-jsx` for the examples.

## Add pages from several modules

One module adds the shell, the frame around every page, and renders `AppRouter`. `Outlet` marks where the page goes. This is `shell.tsx`:

```tsx
import { type IModule, type IModuleConfigurator } from "@shrub/core";
import { IReactConfiguration, ReactModule } from "@shrub/react";
import { AppRouter, IReactRouterConfiguration, ReactRouterModule } from "@shrub/react-router";
import { Link, Outlet } from "react-router";

function Shell() {
    return (
        <>
            <nav><Link to="/">Home</Link> <Link to="/about">About</Link></nav>
            <Outlet />
        </>
    );
}

function Home() {
    return <h1>Home</h1>;
}

export class ShellModule implements IModule {
    readonly name = "shell";
    readonly dependencies = [ReactModule, ReactRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactRouterConfiguration).addRoute({
            id: "shell",
            path: "/",
            Component: Shell,
            children: [{ index: true, Component: Home }]
        });
        config.get(IReactConfiguration).render(<AppRouter />);
    }
}
```

Any other module can add a page to the shell, by the shell's id. This is `about.tsx`:

```tsx
import { type IModule, type IModuleConfigurator } from "@shrub/core";
import { IReactRouterConfiguration, ReactRouterModule } from "@shrub/react-router";

function About() {
    return <h1>About</h1>;
}

export class AboutModule implements IModule {
    readonly name = "about";
    readonly dependencies = [ReactRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactRouterConfiguration).addChildRoute("shell", { path: "about", Component: About });
    }
}
```

The modules can be loaded in any order. This is `main.tsx`:

```tsx
import { ModuleLoader } from "@shrub/core";
import { AboutModule } from "./about.js";
import { ShellModule } from "./shell.js";

ModuleLoader.load([AboutModule, ShellModule]);
```

The `.js` endings are what `nodenext` needs. Leave them out with webpack, which looks for a file with exactly that name unless it is set up otherwise.

The page needs an element with the id `root` for the app to render into:

```html
<div id="root"></div>
```

Routes are React Router's own [route objects](https://reactrouter.com/start/data/route-object), so they can load data and have children. `addChildRoute` adds to a route from `addRoute`, and not to another child route.

Use one router in a page. An app that shows its pages with React needs this one. With both this and `@shrub/vue-3-router`, following a link in one leaves the other on its old page.

## Use the router outside a component

Components use React Router's hooks, such as `useNavigate`. Elsewhere, `IReactRouterService` gives the router once `load` has finished. Reading it before then, such as in a module's `configure`, is an error.

```tsx
import { ModuleLoader } from "@shrub/core";
import { IReactRouterService } from "@shrub/react-router";
import { AboutModule } from "./about.js";
import { ShellModule } from "./shell.js";

ModuleLoader.load([AboutModule, ShellModule]).then(({ services }) => {
    services.get(IReactRouterService).router.navigate("/about");
});
```

## Serve the app from a subfolder

Set `basename` to the path the app is served from. With Vite, that is `import.meta.env.BASE_URL`.

```tsx
import { ModuleLoader } from "@shrub/core";
import { AboutModule } from "./about.js";
import { ShellModule } from "./shell.js";

ModuleLoader.load({
    modules: [AboutModule, ShellModule],
    settings: { "react-router": { basename: "/my-app" } }
});
```
