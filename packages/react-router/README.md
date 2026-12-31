# @shrub/react-router

Lets each [shrub](https://github.com/jjvainav/shrub) module add its own pages to a React app, using [React Router](https://reactrouter.com).

Use it with [@shrub/react](https://github.com/jjvainav/shrub/tree/master/packages/react), which renders the app.

```bash
npm install --save-exact @shrub/core @shrub/react @shrub/react-router react@19 react-dom@19 react-router@8
```

Keep the shrub packages at the same version as each other. Otherwise the app gets two copies of `@shrub/react`, and components can't find their services.

It works in the browser, and rendering on the server isn't supported. In TypeScript, add `@types/react` and `@types/react-dom`, and set `moduleResolution` to `bundler` or `nodenext`, which React Router's types need.

## Add pages from several modules

One module adds the shell, which every page shows inside, and renders `AppRouter`. `Outlet` marks where the page goes. This is `shell.tsx`:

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

export class ShellModule implements IModule {
    readonly name = "shell";
    readonly dependencies = [ReactModule, ReactRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IReactRouterConfiguration).addRoute({ id: "shell", path: "/", Component: Shell });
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

The modules can be loaded in any order:

```tsx
import { ModuleLoader } from "@shrub/core";
import { AboutModule } from "./about";
import { ShellModule } from "./shell";

ModuleLoader.load([AboutModule, ShellModule]);
```

Routes are React Router's own [route objects](https://reactrouter.com/start/data/route-object), so they can load data and have children. `addChildRoute` adds to a route from `addRoute`, and not to another child route.

Use one router in a page, the one made for its framework. With both this and `@shrub/vue-3-router`, following a link in one leaves the other on its old page.

## Use the router outside a component

Components use React Router's hooks, such as `useNavigate`. Elsewhere, `IReactRouterService` gives the router once `load` has finished. Reading it before then, such as in a module's `configure`, is an error.

```tsx
import { ModuleLoader } from "@shrub/core";
import { IReactRouterService } from "@shrub/react-router";
import { AboutModule } from "./about";
import { ShellModule } from "./shell";

const { services } = await ModuleLoader.load([AboutModule, ShellModule]);

await services.get(IReactRouterService).router.navigate("/about");
```

## Serve the app from a subfolder

Set `basename` to the path the app is served from. With Vite, that is `import.meta.env.BASE_URL`.

```tsx
import { ModuleLoader } from "@shrub/core";
import { AboutModule } from "./about";
import { ShellModule } from "./shell";

ModuleLoader.load({
    modules: [AboutModule, ShellModule],
    settings: { "react-router": { basename: "/my-app" } }
});
```
