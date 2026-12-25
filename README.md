# dlaszlo blog

Personal site built with [Chirpy](https://github.com/cotes2020/jekyll-theme-chirpy) and Jekyll. The [Local LLM guide](https://dlaszlo.github.io/localllm/) covers the architecture, building Strata, preparing eight models, switching between them with llama-swap and using Pi for development.

## Local preview

Use Ruby 3.3, Bundler, Git and the build tools for native gems. Enter the repository root. The submodule contains the browser assets.

```bash
git submodule update --init --recursive
export BUNDLE_PATH=vendor/bundle
bundle install
bundle exec jekyll serve --host 127.0.0.1
```

Open [the local preview](http://127.0.0.1:4000/localllm/). Some distributions name the Bundler executable `bundle3.3`.

## Choose a content type

- **Blog post.** Use a dated Markdown file in `_posts/` for news, experiments and opinions. Only posts appear on the blog homepage, in the feed and in the date archive. A short welcome appears until the first post is published.
- **Page.** Use `_tabs/` for permanent destinations such as About and the Local LLM table of contents.
- **Guide chapter.** Put long-form instructional articles in `_guides/`. Copy the metadata from the Ornith guide. Use a unique permalink, a `short` navigation label and a numeric `step`. Use `model: true` for model preparation, `stage: serving` for Strata configuration, `stage: routing` for llama-swap or `stage: pi` for Pi. Chapters without these fields appear under Getting started. Leave out post categories and tags. Include `{% include chapter.html %}` before the body. The Local LLM index and chapter links follow `step`, independent of publication date. Both guides and posts appear in search.

## Add a model guide

Write for someone starting with a clean Ubuntu installation. Every required input must be available from a public source. Omit personal device details, private storage, internal services, local scripts and workstation-specific paths. Explain how readers can discover values for their own systems.

Document the actual source, download, checksums, disk usage, input and output formats, engine geometry and runtime files. Include the matching vision components and a reader check where supported. Record any missing support explicitly. Distinguish testing the image reader from testing a model response.

## Publish a local build

The `main` branch contains the source. GitHub Pages serves the root of `gh-pages`, which contains the generated site and an empty `.nojekyll` file. Commit and push your source changes to `main` first. The optional Actions workflow has no push trigger.

Run from the root of the source checkout. Use a separate production directory so the preview server can keep using `_site`.

```bash
JEKYLL_ENV=production bundle exec jekyll build --destination .site-production &&
  bundle exec htmlproofer .site-production --disable-external
```

Continue only if both commands succeed. For the first publication from a new checkout, clone the existing publication branch once.

```bash
git clone --single-branch --branch gh-pages "$(git remote get-url origin)" .publish
```

Keep `.publish` exclusively for generated files. The sync removes obsolete pages from that copy. Check the staged changes before committing.

```bash
git -C .publish pull --ff-only
test -s .site-production/index.html &&
  test "$(git -C .publish branch --show-current)" = gh-pages &&
  touch .site-production/.nojekyll &&
  rsync -a --delete --exclude=.git .site-production/ .publish/
git -C .publish add -A
git -C .publish diff --cached --stat
```

```bash
git -C .publish commit -m "Publish site from $(git rev-parse --short HEAD)"
git -C .publish push origin gh-pages
```

In **Settings → Pages**, keep [Deploy from a branch](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) set to `gh-pages` and `/ (root)`. GitHub handles delivery of the static files.

The starter code is derived from [Chirpy Starter](https://github.com/cotes2020/chirpy-starter) under the MIT license. The starter license applies to the software. Articles and illustrations are original site content.
