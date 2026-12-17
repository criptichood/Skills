# Dependency triage

`npm audit` is a starting point, not a verdict. Most of what it reports on a
typical Next.js site is either not reachable or not shipped.

## Read it in two passes

```bash
npm audit --omit=dev     # what actually runs in production
npm audit                # everything, including the build
```

The first number is the one that matters. A vulnerability in a package that only
runs during `next build` cannot be exploited on your deployed site, because it is
not there.

A real result from this pattern:

```
npm audit                -> 7 moderate
npm audit --omit=dev     -> 0
```

All seven came from one dev-only chain (`typescript-eslint` and its parser). No
production exposure. That is a clean result, reported honestly, rather than a
`npm audit fix --force` that breaks the toolchain to make a number go to zero.

## Classify each finding

| Question | If no |
| --- | --- |
| Is the package in `dependencies`? | dev-only, lower priority |
| Is the vulnerable code path reachable from your code? | not exploitable by you |
| Is a patched version published? | cannot fix by upgrading |
| Does the fix require a major version bump? | plan it, do not force it |

Only the intersection of "production" and "reachable" is urgent.

## Upgrade, never downgrade

`npm audit fix` sometimes resolves a finding by moving a package backwards to a
version outside the advisory range. That trades a known CVE for an old release
with other known bugs.

Check what you are actually running before and after:

```bash
node -e "const p=require('./package.json'); console.log(p.dependencies['next'])"
```

If the installed version is already the latest, the finding is unfixable today.
Say so, and move on.

## Dev-only chains are usually not fixable

```
typescript-eslint  ->  @typescript-eslint/parser  ->  vulnerable transitive dep
```

If `typescript-eslint@latest` is still inside the advisory range, there is no
patched release. Options:

1. Wait. Track the advisory.
2. Accept it. A linter that runs on your machine, on code you wrote, is a low
   value target.
3. Replace the tool. Rarely worth it for a dev dependency.

Do not pin to a fork to silence the audit output.

## Check the advisory, not the severity label

"Moderate" covers everything from a ReDoS in a function you never call to
prototype pollution in something reachable. Open the advisory link and read:

- the affected range
- the patched range
- the actual attack vector

A ReDoS in a markdown parser that processes model output is real: a crafted
response could hang a serverless function. A prototype pollution in a build tool
is not.

## Keep versions aligned

Framework packages move together:

```
next 16.4.6
eslint-config-next 16.4.6
@next/third-parties 16.4.6
```

Mixing minor versions produces lint rules that do not match the framework and
type definitions that disagree with the runtime. Upgrade them in one commit.

Pin exactly, not with a caret, for these three. A patch release of
`eslint-config-next` has broken builds before.

## Runtime version is a dependency too

```json
"engines": { "node": ">=22.0.0" }
```

`@google/genai` 3.x requires Node 22. Without the field, a deploy on Node 20
installs fine and fails at runtime with a confusing error. Set `engines`, and make
sure your host reads it.

Also check `@types/node`. `^20` types against Node 24 will not fail, but it will
miss APIs that exist and describe ones that do not.

## A clean triage report

```
production dependencies   0 vulnerabilities
dev dependencies          7 moderate, all typescript-eslint chain
patched release           none published as of <date>
reachable from app        no, build-time only
action                    none, tracked
```

That is a finished piece of work. "7 moderate" with no analysis is not.
