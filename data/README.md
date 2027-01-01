# Reference data

Grass types, products, plants and crops, one YAML file each. There are no kinds yet: the Lawn project adds the first ones.

## Layout

`data/<kind>/<slug>.yaml`, where the file name is the entry's `slug`. A slug never changes once released. Apart from this file, only kind folders go directly in `data/`, and links are not followed.

## Fields every entry has

| Field     | Needed | What it is                                                              |
| --------- | ------ | ----------------------------------------------------------------------- |
| `slug`    | yes    | Lowercase letters and digits, joined by single `-`, up to 80 characters |
| `name`    | yes    | What people call it, up to 120 characters                               |
| `sources` | yes    | At least one, each with a `title` and a `url`                           |
| `zones`   | no     | Hardiness zones it applies to, as text (`'7a'`)                         |
| `art`     | no     | A drawing in `static/art/`, named without `.svg`                        |

Each kind adds its own fields. A field the kind does not have is an error, so a misspelt name is reported rather than ignored. A source `url` starts with `http` or `https`.

```yaml
slug: example-entry
name: Example entry
sources:
  - title: Where the facts come from
    url: https://example.com/page
zones: ['7a', '7b']
```

## Writing an entry

State the facts in your own words and give at least one source link so they can be checked. Do not copy or closely paraphrase text from an extension service, a book, a seed packet or any other source.

## Checking

Run `pnpm data:validate` from the repo root. It prints one line for each problem.
