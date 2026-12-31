# @shrub/vue-3

Runs a [Vue 3](https://vuejs.org) app made of [shrub](https://github.com/jjvainav/shrub) modules. Each module can add to the app, and components use the same kind of services as the rest of a shrub app.

Use it when a Vue app is growing into several parts that share services. If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install --save-exact @shrub/core @shrub/vue-3 vue@3.3.4
```

Install the exact version of Vue that `@shrub/vue-3` depends on, as above, so an update doesn't bring in a second copy. A component made with another copy can't reach the services, and may not update when its data changes.

## Mount a component that uses a service

One module mounts the root component, and `useService` gives a component a service in its `setup`.

```typescript
import { createService, IModule, IModuleConfigurator, IServiceRegistration, ModuleLoader, Singleton } from "@shrub/core";
import { IVueConfiguration, useService, VueModule } from "@shrub/vue-3";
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

A component has to be mounted, and only one can be. It is mounted after every module has been configured, so other modules can add to the app first.

Loading `VueModule` without mounting a component fails. In an app whose shell is made with another framework, use the router made for that framework rather than [vue-3-router](https://github.com/jjvainav/shrub/tree/master/packages/vue-3-router), which loads Vue.

## Add to the Vue app from a module

`configure` gives a module the Vue app before the root component is mounted. Use it to add a plugin, a directive or a shared component.

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue-3";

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

```typescript
import { ModuleLoader } from "@shrub/core";
import { VueModule } from "@shrub/vue-3";

ModuleLoader.load({
    modules: [VueModule],
    settings: { vue: { el: "#main" } }
});
```

## Related packages

- [vue-3-router](https://github.com/jjvainav/shrub/tree/master/packages/vue-3-router) lets each module add its own routes.
- [vue-3-i18n](https://github.com/jjvainav/shrub/tree/master/packages/vue-3-i18n) translates the app.

[The examples](https://github.com/jjvainav/shrub#where-to-go-next) include several Vue 3 apps, bundled with webpack.
