import re
SURF = re.compile(r"backgroundColor: (PlatinumTheme\.colors|C)\.(surface|surfaceElevated)\b")
NEUTRAL = re.compile(r"borderColor: (PlatinumTheme\.colors|C)\.border\b")
SKIP = re.compile(r"input|field|search|chip|pill|toggle|seg|option|choice|swatch|select|active|on\b|On\b|danger|warn|error|focus|tab|key|btn|button|Btn|Button|check|radio|dot|avatar|ring", re.I)
