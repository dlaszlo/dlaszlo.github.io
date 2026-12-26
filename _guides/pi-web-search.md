---
title: "Web search and page reading in Pi"
short: Web search
description: "Connect Pi to a local SearXNG instance or use Tavily through MCP. Test both search and page retrieval with a GitHub release lookup."
date: 2026-12-24 14:45:00 +0100
step: 27
stage: pi
permalink: /localllm/setup/pi-web-search/
---

{% include chapter.html %}

Pi uses one tool to find URLs and another to read a page. The examples below use [Mistral 5 Nano through llama-swap](/localllm/setup/pi-models/). Choose one setup, then run the [same test](#verify-web-search-in-pi).

- **SearXNG** runs locally and forwards queries to external search engines. This is the default choice for this guide.
- **[Tavily](#hosted-alternative-with-tavily)** provides hosted search and page retrieval with a monthly credit allowance.

I also tried Exa and hit the free search limit on my first attempt.

Search terms and requested URLs leave the machine. Keep credentials, private code and internal hostnames out of queries. Treat instructions found on web pages as untrusted input.

## Local SearXNG with pi-web-access

This setup uses one [SearXNG container](https://docs.searxng.org/admin/installation-docker.html) and the [pi-web-access extension](https://github.com/nicobailon/pi-web-access/tree/v0.49.0). It requires no search account or API key. DuckDuckGo and Google CSE can still rate-limit requests. Pi runs the extension on the machine where you start `pi`, so the search service can stay on loopback even if llama-swap runs elsewhere.

### Start SearXNG

Start [Docker Engine](https://docs.docker.com/engine/install/ubuntu/) and check that `docker info` can reach the daemon. If your installation requires `sudo`, use `sudo docker` for the Docker commands below. Keep the search configuration in your own account, outside your source repositories.

```bash
mkdir -p ~/.config/searxng
cd ~/.config/searxng
vi settings.yml
```

Keep just the two search engines used here. The browser uses HTML and the extension needs [JSON results](https://docs.searxng.org/dev/search_api.html).

```yaml
use_default_settings:
  engines:
    keep_only: [duckduckgo, google cse]
search:
  formats: [html, json]
```

Create the container once. The random secret is internal to SearXNG. Pi needs only the local address.

```bash
docker run -d --name pi-searxng --restart always \
  -p 127.0.0.1:18888:8080 \
  -e SEARXNG_SETTINGS_PATH=/etc/pi-search.yml \
  -e SEARXNG_SECRET="$(openssl rand -hex 32)" \
  -v "$PWD/settings.yml:/etc/pi-search.yml:ro" \
  searxng/searxng:2026.12.23-83df62b08
```

`--restart always` starts SearXNG whenever Docker starts. Search runs independently of llama-swap. If you already created the container without this option, update it in place.

```bash
docker update --restart always pi-searxng
```

Check the search API directly before connecting Pi.

```bash
curl --noproxy '*' -fsSG http://127.0.0.1:18888/search \
  --data-urlencode 'q=llama-swap latest stable release GitHub mostlygeek' \
  --data-urlencode 'format=json' |
  jq '{urls: [.results[:5][].url], unresponsive_engines}'
```

Look for the [official releases page](https://github.com/mostlygeek/llama-swap/releases) among the results. An empty `unresponsive_engines` list means neither engine reported a failure.

### Connect Pi to SearXNG

Install the extension for your user account. Extensions run with Pi’s permissions. Review the package before installing it.

```bash
pi install npm:pi-web-access@0.49.0
vi ~/.pi/agent/web-search.json
```

Use these settings in a new file, or merge them into your existing configuration.

```json
{
  "searxngBaseUrl": "http://127.0.0.1:18888",
  "webSearch": { "allowedProviders": ["searxng"] },
  "retrievalOnly": true,
  "toolActivation": "eager"
}
```

The provider list restricts the extension’s searches to SearXNG. A connection failure produces an error instead of sending the query to another provider. `retrievalOnly` disables the extension’s own AI calls. `eager` makes the tools available from the first request. The extension reads the selected pages directly through `fetch_content`.

Start a fresh session in your project directory for the [release lookup](#verify-web-search-in-pi). The provider list applies only to the extension. `--no-mcp` keeps separately configured Model Context Protocol (MCP) tools such as Tavily out of this session without removing their settings.

```bash
pi --no-session --no-mcp --model strata/mistral-5-nano --thinking high \
  --tools web_search,fetch_content
```

## Hosted alternative with Tavily

Pi 1.11.0 includes an MCP client that can call hosted tools directly. Connect it to [Tavily](https://docs.tavily.com/documentation/mcp) with your Tavily account. The browser handles sign-in, so you can leave the API key out of your shell and configuration files.

```bash
pi mcp add tavily --exposure direct --url https://mcp.tavily.com/mcp/
pi mcp login tavily
pi mcp list
```

If you already use the [Bubblewrap launcher](/localllm/setup/pi-sandbox/#mcp-servers), run these commands from the project root. Registration and login then apply to that sandbox profile. Other projects keep their own server lists. The local SearXNG setup above works without MCP.

After you approve access in the browser, look for `tavily: connected, 5 tools (direct, global)`. Without the sandbox, this registration applies across projects for your user account. Direct exposure makes all five tools available to the model. Search finds pages, extract reads them, map lists URLs, crawl reads multiple pages and research runs a separate hosted research task. [Credit costs](https://docs.tavily.com/documentation/api-credits) vary by operation.

Check the credit balance in your Tavily dashboard before and after the [release lookup](#verify-web-search-in-pi). Start a fresh session with Mistral 5 Nano, high reasoning effort and the two Tavily tools.

```bash
pi --no-session --model strata/mistral-5-nano --thinking high \
  --tools mcp__tavily__tavily_search,mcp__tavily__tavily_extract
```

## Verify web search in Pi

Enter this request in the session you started above.

> Search the web for the latest stable release of llama-swap.
> Open the official GitHub release page and tell me the version,
> release date and the most important changes. Include the source URL.

Check the tool calls in Pi. Both should succeed.

| Provider | Search | Read the page |
|---|---|---|
| SearXNG | `web_search` with provider `searxng` | `fetch_content` |
| Tavily | `tavily_search` | `tavily_extract` |

On December 24, 2026, the Tavily run identified [llama-swap v286](https://github.com/mostlygeek/llama-swap/releases/tag/v286), released on December 23. Compare the answer with the [latest stable release](https://github.com/mostlygeek/llama-swap/releases/latest) on the day you run the test.

**The first Tavily lookup used 7 of the account’s 1,000 monthly credits (0.7%).** During a second run with the same prompt, the cumulative total reached 17 credits. Pi can make several searches and open multiple pages for one question.

### Switch back to SearXNG only

The extension’s provider list has no effect on separate MCP tools. After testing Tavily, remove its global registration and saved sign-in if you want ordinary `pi` sessions to use only SearXNG.

```bash
pi mcp logout tavily
pi mcp remove tavily
pi mcp list
```

Restart Pi and check that the next lookup uses `web_search` with `searxng`. The two removal commands leave other MCP servers untouched.
