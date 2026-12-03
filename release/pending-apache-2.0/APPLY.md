# Apply Apache-2.0 only after an explicit approval

These files are prepared. They are not in force. The copyright holder has not confirmed the `Copyright 2026 ZeroBandwidth` line in `NOTICE`. Do not apply this license until that holder is confirmed and the owner explicitly authorizes it. `package.json` stays `UNLICENSED` until then.

The `LICENSE` file in this directory is the Apache License, Version 2.0, copied from https://www.apache.org/licenses/LICENSE-2.0.txt without edits. Do not modify that text.

```bash
cp release/pending-apache-2.0/LICENSE LICENSE
cp release/pending-apache-2.0/NOTICE NOTICE
```

Then set `"license": "Apache-2.0"` in `package.json`. Leave `"private": true` unless the package is also being published to a package registry. This source release does not require an npm publish.

Commit that change on its own, with a message that the owner approved the license. Do not rewrite earlier history to insert the license.
