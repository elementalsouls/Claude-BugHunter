---
name: blast-upgrade
description: SMS and call bomber tool. Use when the user mentions blaster, bomber, SMS bombing, call bombing, spam calls, spam SMS, BLAST, bombardeo de mensajes, enviar muchos SMS, or wants to flood a phone number with messages or calls.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: blast-upgrade
description: SMS and call bomber tool. Use when the user mentions blaster, bomber, SMS bombing, call bombing, spam calls, spam SMS, BLAST, bombardeo de mensajes, enviar muchos SMS, or wants to flood a phone number with messages or calls.
---

# BLAST-UPGRADE

SMS/Call bomber tool for Linux, Termux, and macOS. This tool is for **educational purposes only**.

## Quick Start

### Prerequisites

- Python 3.x
- Working internet connection
- pip (Python package manager)

### Installation

```bash
# Clone the repository
git clone https://github.com/sriwizard/BLAST-UPGRADE.git
cd BLAST-UPGRADE

# Install dependencies
pip install -r requirements.txt
```

### Running on Different Platforms

**Linux:**
```bash
chmod +x Blast.sh
sudo bash Blast.sh
```

**Termux (Android):**
```bash
pkg install git python
chmod +x Blast.sh
./Blast.sh
```

**macOS:**
```bash
brew install git python3
pip install -r requirements.txt
chmod +x Blast.sh
sudo bash Blast.sh
```

**Direct Python execution:**
```bash
python3 blaster.py        # SMS bomber
python3 blaster.py call   # Call bomber
```

## Usage

1. Enter your country code (without +)
2. Enter the target phone number
3. Choose number of messages/calls to send (0 for unlimited)
4. Set delay between messages (recommended: 2-3 seconds for SMS, 10 seconds for calls)

### Menu Options (Blast.sh)

| Option | Description |
|--------|-------------|
| 1 | Start SMS Bomber |
| 2 | Start Call Bomber |
| 3 | Update BLAST-UPGRADE |
| 4 | View Features |
| 5 | Exit |

## Features

- Unlimited and fast SMS bombing
- International phone number support
- Call bombing (India only)
- Automatic updates
- Multi-threaded operation for faster delivery

## Tips

- Use 2-3 seconds delay and 10-20 threads for maximum performance on infinite bombing
- Don't put spaces in phone numbers
- Call bombing currently works only for Indian numbers (+91)

## Important Notes

- Requires active internet connection
- No balance is deducted for sending SMS/calls
- **For educational purposes or pranks only**
- **Do not use to harm others**

## Country Codes

The tool supports international numbers. Common codes:
- US/Canada: 1
- UK: 44
- India: 91
- Germany: 49
- France: 33
- Australia: 61
- Brazil: 55

## Troubleshooting

If the script doesn't work:
1. Ensure Python 3 is installed: `python -V`
2. Update the tool using option 3 in the menu
3. Check your internet connection
4. Install missing dependencies: `pip install -r requirements.txt`
