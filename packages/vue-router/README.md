# @shrub/vue-router

Lets each module of a [shrub](https://github.com/jjvainav/shrub) Vue 3 app add its own routes to [Vue Router](https://router.vuejs.org).

It builds on [@shrub/vue](https://github.com/jjvainav/shrub/tree/master/packages/vue). If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/vue @shrub/vue-router vue@3 vue-router@5
npm install --save-dev esbuild
```

Your app installs Vue and Vue Router itself, as above, and shrub uses those copies. Vue 3 from 3.3.4 works, with Vue Router 5, or 4 from 4.2.2. A newer Vue Router can need a newer Vue.

## Add routes from modules

Here `HomeModule` and `AboutModule` each add a page, and `ShellModule` mounts the component that shows the current one. Put this in `src/main.ts`:

```typescript
import { IModule, IModuleConfigurator, ModuleLoader } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue";
import { IVueRouterConfiguration, VueRouterModule } from "@shrub/vue-router";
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
npx esbuild src/main.ts --bundle --outfile=public/main.js --servedir=public --serve-fallback=public/index.html \
  --define:__VUE_OPTIONS_API__=true \
  --define:__VUE_PROD_DEVTOOLS__=false \
  --define:__VUE_PROD_HYDRATION_MISMATCH_DETAILS__=false
```

Open http://localhost:8000 and follow the links.

## Render on the server

In an app that is [rendered on the server](https://github.com/jjvainav/shrub/tree/master/packages/vue#render-on-the-server), answer every page's URL, such as with `server.get("*", …)`, and send the router to that page before rendering:

```typescript
import { IVueRouterService } from "@shrub/vue-router";

const { router } = modules.services.get(IVueRouterService);
await router.push(req.url);
await router.isReady();
```
