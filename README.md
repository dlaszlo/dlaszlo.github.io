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

## Check and deploy

```bash
JEKYLL_ENV=production bundle exec jekyll build
bundle exec htmlproofer _site --disable-external
```

Before the first deployment, open **Settings → Pages → Build and deployment** and [set Source to GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). The workflow uses the locked gems and checks out the browser assets submodule. The Pages workflow builds updates to `main` and checks internal links before deployment.

The starter code is derived from [Chirpy Starter](https://github.com/cotes2020/chirpy-starter) under the MIT license. The starter license applies to the software. Articles and illustrations are original site content.
