import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import main
from generator import validate_gbnf


class FirstRunTest(unittest.IsolatedAsyncioTestCase):
    async def test_starter_grammar_and_saved_config_survive_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "config.yaml")
            with patch.object(main, "CONFIG_PATH", str(path)):
                async with main.lifespan(main.app):
                    config = main.load_config()
                    validate_gbnf(config["schemas"]["triage"]["grammar"])
                    config["schemas"].clear()
                    await main.update_configuration_editor(main.ConfigDocument(config=config))
                async with main.lifespan(main.app):
                    self.assertEqual(main.load_config(), config)
