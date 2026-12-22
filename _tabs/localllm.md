---
icon: fas fa-microchip
order: 0
permalink: /localllm/
---

## Setup

Build Strata on Ubuntu, then pick a model. Each guide starts with public downloads and ends with a check of the image reader. Ornith needs less preparation. Qwen4 takes you through weight conversion.

{% assign local_posts = site.categories['Local LLM'] %}
{% assign guides = local_posts | where: 'series', 'Setup' | sort: 'step' %}
<ol class="setup-list">
{% for guide in guides %}
  <li><a href="{{ guide.url | relative_url }}"><span>{{ guide.step | prepend: '0' | slice: -2, 2 }}</span><strong>{{ guide.title | escape }}</strong><small>{{ guide.description | escape }}</small></a></li>
{% endfor %}
</ol>

{% assign notes = local_posts | where_exp: 'item', "item.series != 'Setup'" %}
{% if notes.size > 0 %}
## Field notes

{% for note in notes %}
- [{{ note.title }}]({{ note.url | relative_url }})
{% endfor %}
{% endif %}
