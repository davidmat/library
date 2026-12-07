![Hono](https://raw.githubusercontent.com/honojs/hono/main/docs/images/hono-title.png)

* * *

![GitHub Workflow Status](https://camo.githubusercontent.com/4281d53a95734878d8eb2530f4ec4479c566de9a6775468ecd1fbd073de8f71c/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f616374696f6e732f776f726b666c6f772f7374617475732f686f6e6f6a732f686f6e6f2f63692e796d6c3f6272616e63683d6d61696e) ![GitHub](https://camo.githubusercontent.com/2935f99d42f5b7c7bd93ab77cb23f71d2feebfeba7f83bf7292996f04acadf27/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f6c6963656e73652f686f6e6f6a732f686f6e6f) ![npm](https://camo.githubusercontent.com/4ec201ac5418d8011b5049dfd1bbe3b7b8a432f90438e2809827dc4923de6704/68747470733a2f2f696d672e736869656c64732e696f2f6e706d2f762f686f6e6f) ![npm](https://camo.githubusercontent.com/ab9e94b3f19f4c1102756232a0732e00c6dad9c40c9731684e6347b9c490d9b1/68747470733a2f2f696d672e736869656c64732e696f2f6e706d2f646d2f686f6e6f) ![JSR](https://camo.githubusercontent.com/51f1b478d0cdf7fffd95d98f6470374e0f3f3967519ec56a3d627e1af194f564/68747470733a2f2f6a73722e696f2f6261646765732f40686f6e6f2f686f6e6f) ![Bundle Size](https://camo.githubusercontent.com/70725c65dafdf6b5e636ced3303518d0db140012f444049c9d317d98d184b532/68747470733a2f2f696d672e736869656c64732e696f2f62756e646c6570686f6269612f6d696e2f686f6e6f) ![Bundle Size](https://camo.githubusercontent.com/fe7a2a16f938ef17e23ee4568e595cb311fd41b3ae81ab5cfc563253b6ee47fa/68747470733a2f2f696d672e736869656c64732e696f2f62756e646c6570686f6269612f6d696e7a69702f686f6e6f) ![GitHub commit activity](https://camo.githubusercontent.com/2848fa0287ff697fbe4a7293d9bea243e794d53b515d18998236431b64060707/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f636f6d6d69742d61637469766974792f6d2f686f6e6f6a732f686f6e6f) ![GitHub last commit](https://camo.githubusercontent.com/497660e2bf8af364702f6b69f36a48264cbbe16ca5d5fbcb2194ffd8780adfba/68747470733a2f2f696d672e736869656c64732e696f2f6769746875622f6c6173742d636f6d6d69742f686f6e6f6a732f686f6e6f) ![codecov](https://camo.githubusercontent.com/217f1fdc6c7abb3d77a8e08790f49b21daee4cebe745f71822d6104e5b70e714/68747470733a2f2f636f6465636f762e696f2f6769746875622f686f6e6f6a732f686f6e6f2f67726170682f62616467652e737667) ![Discord badge](https://camo.githubusercontent.com/8d5ca9f17f5e2720e9c79e7ca189c28ae51747a8f48c3db79fb484081967e3ad/68747470733a2f2f696d672e736869656c64732e696f2f646973636f72642f313031313330383533393831393539373834343f6c6162656c3d446973636f7264266c6f676f3d446973636f7264)

Hono - ***means flame🔥 in Japanese*** - is a small, simple, and ultrafast web framework built on Web Standards. It works on any JavaScript runtime: Cloudflare Workers, Fastly Compute, Deno, Bun, Vercel, AWS Lambda, Lambda@Edge, and Node.js.

Fast, but not only fast.

```ts
import { Hono } from 'hono'
const app = new Hono()

app.get('/', (c) => c.text('Hono!'))

export default app
```

## Quick Start

```shell
npm create hono@latest
```

## Features

-   **Ultrafast** 🚀 - The router `RegExpRouter` is really fast. Not using linear loops. Fast.
-   **Lightweight** 🪶 - The `hono/tiny` preset is under 12kB. Hono has zero dependencies and uses only the Web Standard API.
-   **Multi-runtime** 🌍 - Works on Cloudflare Workers, Fastly Compute, Deno, Bun, AWS Lambda, Lambda@Edge, or Node.js. The same code runs on all platforms.
-   **Batteries Included** 🔋 - Hono has built-in middleware, custom middleware, and third-party middleware. Batteries included.
-   **Delightful DX** 😃 - Super clean APIs. First-class TypeScript support. Now, we've got "Types".

## Documentation

The documentation is available on hono.dev.

## Migration

The migration guide is available on docs/MIGRATION.md.

## Communication

X and Discord channel are available.

## Contributing

Contributions Welcome! You can contribute in the following ways.

-   Create an Issue - Propose a new feature. Report a bug.
-   Build middleware and libraries - Grow the Hono ecosystem.
-   Share - Share your thoughts on the Blog, X, and others.
-   Sponsor - Support the maintainers through GitHub Sponsors: @yusukebe and @usualoma.
-   Make your application - Please try to use Hono.

For more details, see docs/CONTRIBUTING.md.

## Contributors

Thanks to all contributors!

## Authors

Yusuke Wada https://github.com/yusukebe

*RegExpRouter*, *SmartRouter*, *LinearRouter*, and *PatternRouter* are created by Taku Amano https://github.com/usualoma

## License

Distributed under the MIT License. See LICENSE for more information.
