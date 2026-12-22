"""Names the parts of the Hearth integration share."""

from typing import Final

DOMAIN: Final = "hearth"

# Where Home Assistant shows Hearth's own screens. Hearth is told this path, so
# its pages name their files and their links below it.
UI_PATH: Final = "/api/hearth/ui"
KEY_PATH: Final = "/api/hearth/key"
PANEL_PATH: Final = "hearth"
PANEL_SCRIPT: Final = "/hearth_static/hearth-panel.js"

CONF_PHONES: Final = "phones"
CONF_ALERTS: Final = "alerts"
CONF_QUIET_FROM: Final = "quiet_from"
CONF_QUIET_UNTIL: Final = "quiet_until"

ALERT_CARE: Final = "care"
ALERT_TASKS: Final = "tasks"
ALERT_EVENTS: Final = "events"
ALERTS: Final = (ALERT_CARE, ALERT_TASKS, ALERT_EVENTS)

DEFAULT_QUIET_FROM: Final = "21:30:00"
DEFAULT_QUIET_UNTIL: Final = "07:30:00"
