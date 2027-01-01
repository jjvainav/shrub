# @shrub/vue

Runs a [Vue 3](https://vuejs.org) app made of [shrub](https://github.com/jjvainav/shrub) modules. Each module can add to the app, and components use the same kind of services as the rest of a shrub app.

Use it when a Vue app is growing into several parts that share services. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install --save-exact @shrub/core @shrub/vue vue@3
```

Your app installs Vue itself, as above, and shrub uses that copy. Any Vue 3 release from 3.3.4 works.

## Mount a component that uses a service

One module mounts the root component, and `useService` gives a component a service in its `setup`.

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, ModuleLoader, Singleton } from "@shrub/core";
import { IVueConfiguration, useService, VueModule } from "@shrub/vue";
import { defineComponent, h, ref } from "vue";

const ICounterService = createService<ICounterService>("counter-service");
interface ICounterService {
    increment(): number;
}

@Singleton
class CounterService implements ICounterService {
    private count = 0;

    increment(): number {
        return ++this.count;
    }
}

const Counter = defineComponent({
    setup() {
        const counter = useService(ICounterService);
        const count = ref(0);

        return () => h("button", { onClick: () => count.value = counter.increment() }, `Clicked ${count.value} times`);
    }
});

class CounterModule implements IModule {
    readonly name = "counter";
    readonly dependencies = [VueModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(ICounterService, CounterService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).mount(Counter);
    }
}

ModuleLoader.load([CounterModule]);
```

The page needs an element with the id `app` for the component to mount to:

```html
<div id="app"></div>
```

A component from a `.vue` file works the same way. In a template, `$services` gives the service collection.

An app mounts exactly one component. It is mounted after every module has been configured, so other modules can add to the app first.

## Add to the Vue app from a module

`configure` gives a module the Vue app before the root component is mounted. Use it to add a plugin, a directive or a shared component.

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue";

export class FocusModule implements IModule {
    readonly name = "focus";
    readonly dependencies = [VueModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).configure(app => {
            app.directive("focus", { mounted: el => el.focus() });
        });
    }
}
```

## Settings

Settings for this module go under the name `vue`:

| Setting | What it does |
| --- | --- |
| `el` | The id of the element to mount to. The default is `#app`. |
| `ssr` | Set to `true` on both the server and the client when the app is rendered on the server. |
| `isServer` | Set to `true` on the server when `ssr` is on. The component isn't mounted, and `IVueAppService` gives the Vue app to render. |

With the `CounterModule` from the first example:

```typescript
import { ModuleLoader } from "@shrub/core";

ModuleLoader.load({
    modules: [CounterModule],
    settings: { vue: { el: "#main" } }
});
```

## Render on the server

The server sends the page already rendered, and the browser takes it over.

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/vue vue@3
npm install express@4
npm install --save-dev typescript @types/express@4 esbuild
```

Add a `tsconfig.json`:

```json
{
    "compilerOptions": {
        "module": "nodenext",
        "outDir": "dist",
        "rootDir": "src",
        "strict": true,
        "target": "es2022"
    },
    "include": ["src"]
}
```

The server and the browser load the same module, in `src/app.ts`:

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue";
import { defineComponent, h, ref } from "vue";

const Counter = defineComponent({
    setup() {
        const count = ref(0);
        return () => h("button", { onClick: () => count.value++ }, `Clicked ${count.value} times`);
    }
});

export class AppModule implements IModule {
    readonly name = "app";
    readonly dependencies = [VueModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).mount(Counter);
    }
}
```

`src/server.ts` renders it for each request:

```typescript
import { ModuleLoader } from "@shrub/core";
import { IVueAppService } from "@shrub/vue";
import express from "express";
import { renderToString } from "vue/server-renderer";
import { AppModule } from "./app";

const server = express();
// index: false leaves "/" to the route below, whatever is in the folder
server.use(express.static("public", { index: false }));

server.get("/", async (req, res, next) => {
    try {
        // each request gets its own app, so no state is shared between visitors
        const modules = await ModuleLoader.load({
            modules: [AppModule],
            settings: { vue: { ssr: true, isServer: true } }
        });

        try {
            const html = await renderToString(modules.services.get(IVueAppService).app);
            res.send(`<!DOCTYPE html><div id="app">${html}</div><script src="/client.js"></script>`);
        }
        finally {
            await modules.dispose();
        }
    }
    catch (error) {
        // Express 4 doesn't catch what an async handler throws
        next(error);
    }
});

server.listen(3000, () => console.log("Listening on http://localhost:3000"));
```

`src/client.ts` takes over in the browser:

```typescript
import { ModuleLoader } from "@shrub/core";
import { AppModule } from "./app";

ModuleLoader.load({
    modules: [AppModule],
    settings: { vue: { ssr: true } }
});
```

Build and start it:

```bash
npx tsc
npx esbuild src/client.ts --bundle --outfile=public/client.js \
  --define:__VUE_OPTIONS_API__=true \
  --define:__VUE_PROD_DEVTOOLS__=false \
  --define:__VUE_PROD_HYDRATION_MISMATCH_DETAILS__=false
node dist/server.js
```

Open http://localhost:3000. The button is in the page the server sends, and counts clicks once the browser code has run.

## Related packages

- [@shrub/vue-router](https://github.com/jjvainav/shrub/tree/master/packages/vue-router) lets each module add its own routes.
- [@shrub/vue-i18n](https://github.com/jjvainav/shrub/tree/master/packages/vue-i18n) translates the app.

Both load Vue, so an app made with another framework needs the router and translations for that framework instead.
