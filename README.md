# dlaszlo blog

Personal site built with [Chirpy](https://github.com/cotes2020/jekyll-theme-chirpy) and Jekyll. The Local LLM section starts with a source build of Strata and follows each model through preparation and image encoding.

## Local preview

Use Ruby 3.3, Bundler, Git and the build tools for native gems. Enter the repository root. The submodule contains the browser assets.

```bash
git submodule update --init --recursive
export BUNDLE_PATH=vendor/bundle
bundle install
bundle exec jekyll serve --host 127.0.0.1
```

Open [the local preview](http://127.0.0.1:4000/localllm/). Some distributions name the Bundler executable `bundle3.3`.

## Add a model guide

Create a dated Markdown post in `_posts`. Use the metadata from the Ornith post, a unique permalink, a cover and the next step number. The Local LLM tab lists posts with category `Local LLM` and series `Setup` in step order. Omit the series for field notes.

Write for someone starting with a clean Ubuntu installation. Every required input must be available from a public source. Omit personal device details, private storage, internal services, local scripts and workstation-specific paths. Explain how readers can discover values for their own systems.

Document the actual source, download, checksums, disk usage, input and output formats, engine geometry and runtime files. Include the matching vision components and a reader check where supported. Record any missing support explicitly. Distinguish testing the image reader from testing a model response.

## Check and deploy

```bash
JEKYLL_ENV=production bundle exec jekyll build
bundle exec htmlproofer _site --disable-external
```

Use GitHub Actions as the GitHub Pages source. The Pages workflow builds updates to `main` and checks internal links before deployment.

The starter code is derived from [Chirpy Starter](https://github.com/cotes2020/chirpy-starter) under the MIT license. The starter license applies to the software. Articles and illustrations are original site content.
