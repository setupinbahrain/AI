"""Engine configuration: the entity namespace comes first (autopsy Part D, rule 1).

The entity registry below defines the durable page namespace. Feeds are topic
lanes; every accepted story must attach to at least one entity.
"""
from .models import Entity

SITE_NAME = "AI Pulse"
BASE_URL = "https://example.com"   # set to the production origin before deploy

# Topic lanes: name -> RSS/Atom feed URL (Google News RSS works unauthenticated)
FEEDS: dict[str, str] = {
    "ai-news": "https://news.google.com/rss/search?q=artificial+intelligence&hl=en-US&gl=US&ceid=US:en",
    "llm-news": "https://news.google.com/rss/search?q=large+language+model&hl=en-US&gl=US&ceid=US:en",
}

ENTITIES: list[Entity] = [
    Entity("openai", "OpenAI", "company", ["ChatGPT", "GPT-5", "GPT-4", "Sam Altman"],
           "Maker of ChatGPT and the GPT model family.", "https://openai.com",
           related=["anthropic", "google-deepmind", "microsoft"]),
    Entity("anthropic", "Anthropic", "company", ["Claude", "Dario Amodei"],
           "AI safety company behind the Claude model family.", "https://anthropic.com",
           related=["openai", "google-deepmind", "amazon"]),
    Entity("google-deepmind", "Google DeepMind", "company", ["DeepMind", "Gemini", "Google AI"],
           "Google's AI research division, maker of Gemini.", "https://deepmind.google",
           related=["openai", "anthropic", "meta-ai"]),
    Entity("microsoft", "Microsoft", "company", ["Copilot", "Azure AI", "Satya Nadella"],
           "Builds Copilot and hosts frontier models on Azure.", "https://microsoft.com",
           related=["openai", "nvidia"]),
    Entity("meta-ai", "Meta AI", "company", ["Llama", "Meta Platforms", "Zuckerberg"],
           "Meta's AI arm, maker of the open-weight Llama models.", "https://ai.meta.com",
           related=["google-deepmind", "mistral"]),
    Entity("nvidia", "Nvidia", "company", ["NVDA", "Jensen Huang", "GPU", "CUDA"],
           "Dominant supplier of AI training and inference chips.", "https://nvidia.com",
           related=["microsoft", "amazon"]),
    Entity("amazon", "Amazon", "company", ["AWS", "Bedrock", "Trainium"],
           "Cloud provider (AWS) and AI investor.", "https://aws.amazon.com",
           related=["anthropic", "nvidia"]),
    Entity("mistral", "Mistral AI", "company", ["Mistral"],
           "French frontier-model lab known for efficient open models.", "https://mistral.ai",
           related=["meta-ai", "openai"]),
]

ENTITY_INDEX = {e.slug: e for e in ENTITIES}

# Quality-gate thresholds (autopsy Part D, rule 5)
MIN_TITLE_WORDS = 4
MIN_SUMMARY_CHARS = 40            # thin-content floor
DUP_JACCARD_THRESHOLD = 0.70      # title token overlap => near-duplicate
NEWS_SITEMAP_WINDOW_HOURS = 48    # Google News sitemap freshness window

# Circuit-breaker (autopsy Part D, rule 6): entity cohorts with fewer than
# this many impressions in data/metrics.json get noindex until they recover.
PRUNE_MIN_IMPRESSIONS = 10
