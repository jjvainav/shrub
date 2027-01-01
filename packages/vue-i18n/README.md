# @shrub/vue-i18n

Translates a Vue 3 app made of [shrub](https://github.com/jjvainav/shrub) modules, with [Vue I18n](https://vue-i18n.intlify.dev). Each module adds the messages for its own part of the app.

It builds on [@shrub/vue](https://github.com/jjvainav/shrub/tree/master/packages/vue). If you are new to shrub, start with [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm init -y
npm install --save-exact @shrub/core @shrub/vue @shrub/vue-i18n vue@3 vue-i18n@11
npm install --save-dev esbuild
```

Your app installs Vue and Vue I18n itself, as above, and shrub uses those copies. Vue 3 from 3.3.4 works, with Vue I18n 11 from 11.4.22.

In a TypeScript app, turn on `skipLibCheck` in your `tsconfig.json` until the app uses Vue 3.6. The types of Vue I18n 11 need it with earlier versions.

## Add messages from a module

A module registers its messages by language, and its components translate them with `IVueI18nService`. Put this in `src/main.ts`:

```typescript
import { IModule, IModuleConfigurator, ModuleLoader } from "@shrub/core";
import { IVueConfiguration, useService, VueModule } from "@shrub/vue";
import { IVueI18nConfiguration, IVueI18nService, VueI18nModule } from "@shrub/vue-i18n";
import { defineComponent, h } from "vue";

const Greeting = defineComponent({
    setup() {
        const i18n = useService(IVueI18nService);

        return () => [
            h("p", i18n.translate("greeting.hello", { name: "Ada" })),
            h("button", { onClick: () => i18n.setLocale("en-US") }, "English"),
            h("button", { onClick: () => i18n.setLocale("es") }, "Español")
        ];
    }
});

class GreetingModule implements IModule {
    readonly name = "greeting";
    readonly dependencies = [VueModule, VueI18nModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueI18nConfiguration).register({
            "en-US": { greeting: { hello: "Hello, {name}!" } },
            "es": { greeting: { hello: "¡Hola, {name}!" } }
        });
        config.get(IVueConfiguration).mount(Greeting);
    }
}

ModuleLoader.load([GreetingModule]);
```

Add `public/index.html`:

```html
<!DOCTYPE html>
<meta charset="utf-8">
<div id="app"></div>
<script src="/main.js"></script>
```

Bundle and serve it with [esbuild](https://esbuild.github.io):

```bash
npx esbuild src/main.ts --bundle --outfile=public/main.js --servedir=public \
  --define:__VUE_OPTIONS_API__=true \
  --define:__VUE_PROD_DEVTOOLS__=false \
  --define:__VUE_PROD_HYDRATION_MISMATCH_DETAILS__=false
```

Open http://localhost:8000 and switch between the languages.

## Choose the language

The app starts in the language that the `lang` attribute of the page's `html` element names, or in `en-US`. The name has to match one that the messages are registered under, such as `en-US` rather than `en`.

The `locale` setting under `vue-i18n` chooses the language instead:

```typescript
ModuleLoader.load({
    modules: [GreetingModule],
    settings: { "vue-i18n": { locale: "es" } }
});
```

## Load a language when it is needed

Messages can live in a file for each language, such as `src/locales/es.json`:

```json
{ "greeting": { "hello": "¡Hola, {name}!" } }
```

With one in place for `en-US` and `es`, register a function in place of the messages. It is called for the language the app starts in, and for each one it switches to:

```typescript
config.get(IVueI18nConfiguration).register(({ locale }) => import(`./locales/${locale}.json`));
```

To have the browser download each file only then, build with code splitting:

```bash
npx esbuild src/main.ts --bundle --splitting --format=esm --outdir=public --servedir=public \
  --define:__VUE_OPTIONS_API__=true \
  --define:__VUE_PROD_DEVTOOLS__=false \
  --define:__VUE_PROD_HYDRATION_MISMATCH_DETAILS__=false
```

The page then loads the script as a module, with `<script type="module" src="/main.js"></script>`.
