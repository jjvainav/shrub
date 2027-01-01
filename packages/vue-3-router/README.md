# @shrub/vue-3-router

Lets each module of a [shrub](https://github.com/jjvainav/shrub) Vue 3 app add its own routes to [Vue Router](https://router.vuejs.org).

It builds on [vue-3](https://github.com/jjvainav/shrub/tree/master/packages/vue-3). If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/vue-3 @shrub/vue-3-router vue@3.3.4 vue-router@4.2.2
npm install --save-dev esbuild
```

Install the exact versions of Vue and Vue Router that the packages depend on, as above, so an update doesn't bring in a second copy.

## Add routes from modules

Here `HomeModule` and `AboutModule` each add a page, and `ShellModule` mounts the component that shows the current one. Put this in `src/main.ts`:

```typescript
import { IModule, IModuleConfigurator, ModuleLoader } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue-3";
import { IVueRouterConfiguration, VueRouterModule } from "@shrub/vue-3-router";
import { defineComponent, h } from "vue";
import { RouterLink, RouterView } from "vue-router";

const Shell = defineComponent({
    setup: () => () => [
        h("nav", [h(RouterLink, { to: "/" }, () => "Home"), " ", h(RouterLink, { to: "/about" }, () => "About")]),
        h(RouterView)
    ]
});

class HomeModule implements IModule {
    readonly name = "home";
    readonly dependencies = [VueRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueRouterConfiguration).addRoute({ path: "/", component: { render: () => h("p", "Welcome") } });
    }
}

class AboutModule implements IModule {
    readonly name = "about";
    readonly dependencies = [VueRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueRouterConfiguration).addRoute({ path: "/about", component: { render: () => h("p", "About us") } });
    }
}

class ShellModule implements IModule {
    readonly name = "shell";
    readonly dependencies = [VueModule, VueRouterModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).mount(Shell);
    }
}

ModuleLoader.load([ShellModule, HomeModule, AboutModule]);
```

Add `public/index.html`:

```html
<!DOCTYPE html>
<div id="app"></div>
<script src="/main.js"></script>
```

Bundle and serve it with [esbuild](https://esbuild.github.io), which answers every route with the page:

```bash
npx esbuild src/main.ts --bundle --outfile=public/main.js --servedir=public --serve-fallback=public/index.html
```

Open http://localhost:8000 and follow the links.

## Render on the server

In an app that is [rendered on the server](https://github.com/jjvainav/shrub/tree/master/packages/vue-3#render-on-the-server), answer every page's URL, such as with `server.get("*", …)`, and send the router to that page before rendering:

```typescript
import { IVueRouterService } from "@shrub/vue-3-router";

const { router } = modules.services.get(IVueRouterService);
await router.push(req.url);
await router.isReady();
```
