# @shrub/react-router

Lets each [shrub](https://github.com/jjvainav/shrub) module add its own pages to a React app, using [React Router](https://reactrouter.com).

Use it with [@shrub/react](https://github.com/jjvainav/shrub/tree/master/packages/react), which renders the app. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/react @shrub/react-router react@19 react-dom@19 react-router@8
npm install --save-dev esbuild typescript @types/react@19 @types/react-dom@19
```

Your app installs React and React Router itself, as above, and shrub uses those copies. React 19 from 19.2.7 works, with React Router 8. Install and build with Node 22.22 or later, which React Router needs. The app runs in the browser, and rendering on the server isn't supported.

Keep the shrub packages at the same version as each other. Otherwise the app gets two copies of `@shrub/react`, and components can't find their services.

Add a `tsconfig.json`. React Router's types need `moduleResolution` to be `bundler` or `nodenext`.

```json
{
    "compilerOptions": {
        "experimentalDecorators": true,
        "jsx": "react-jsx",
        "module": "esnext",
        "moduleResolution": "bundler",
        "noEmit": true,
        "strict": true,
        "target": "es2022"
    },
    "include": ["src"]
}
```

## Add pages from several modules

One module adds the shell, the frame around every page, and renders `AppRouter`. `Outlet` marks where the page goes. This is `src/shell.tsx`:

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

Any other module can add a page to the shell, by the shell's id. This is `src/about.tsx`:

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

The modules can be loaded in any order. This is `src/main.tsx`:

```tsx
import { ModuleLoader } from "@shrub/core";
import { AboutModule } from "./about.js";
import { ShellModule } from "./shell.js";

ModuleLoader.load([AboutModule, ShellModule]);
```

Add `public/index.html`:

```html
<!DOCTYPE html>
<div id="root"></div>
<script src="/main.js"></script>
```

Check the types, then bundle and serve it with [esbuild](https://esbuild.github.io), which answers every route with the page:

```bash
npx tsc
npx esbuild src/main.tsx --bundle --outfile=public/main.js --servedir=public --serve-fallback=public/index.html
```

Open http://localhost:8000 and follow the links.

Routes are React Router's own [route objects](https://reactrouter.com/start/data/route-object), so they can load data and have children. `addChildRoute` adds to a route from `addRoute`, and not to another child route.

Use one router in a page. With a second one, such as `@shrub/vue-router`, following a link in one leaves the other on its old page.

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

Open http://localhost:8000/my-app.
