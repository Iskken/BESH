from __future__ import annotations

import unittest

from price_tracker.money import parse_price


class TestMoney(unittest.TestCase):
    def test_hungarian_formats(self) -> None:
        self.assertEqual(parse_price("159 990 Ft"), (159990.0, "HUF"))
        self.assertEqual(parse_price("159.990 Ft"), (159990.0, "HUF"))
        self.assertEqual(parse_price("159\u00a0990 HUF"), (159990.0, "HUF"))
        self.assertEqual(parse_price("12 990,- Ft"), (12990.0, "HUF"))
        self.assertEqual(parse_price("131.990 forint"), (131990.0, "HUF"))

    def test_international_formats(self) -> None:
        self.assertEqual(parse_price("1.234,56 €"), (1234.56, "EUR"))
        self.assertEqual(parse_price("$1,299.00"), (1299.0, "USD"))
        self.assertEqual(parse_price("£89.99"), (89.99, "GBP"))
        self.assertEqual(parse_price("1 490 Kč"), (1490.0, "CZK"))
        self.assertEqual(parse_price("299,99 zł"), (299.99, "PLN"))
        self.assertEqual(parse_price("450 lei"), (450.0, "RON"))

    def test_plain_numbers_and_separators(self) -> None:
        self.assertEqual(parse_price("12.990", "HUF"), (12990.0, "HUF"))
        self.assertEqual(parse_price("12,99", "EUR"), (12.99, "EUR"))
        self.assertEqual(parse_price("1.234,56", "EUR"), (1234.56, "EUR"))
        self.assertEqual(parse_price(159990, "HUF"), (159990.0, "HUF"))
        self.assertEqual(parse_price(89.99, "GBP"), (89.99, "GBP"))

    def test_rejects_zero_negative_and_invalid(self) -> None:
        self.assertEqual(parse_price(0, "HUF"), (None, None))
        self.assertEqual(parse_price(-100, "HUF"), (None, None))
        self.assertEqual(parse_price("0 Ft"), (None, None))
        self.assertEqual(parse_price("-500 Ft"), (None, None))
        self.assertEqual(parse_price(""), (None, None))
        self.assertEqual(parse_price(None), (None, None))
        self.assertEqual(parse_price(True), (None, None))

    def test_rejects_installments(self) -> None:
        self.assertEqual(parse_price("havi 9 990 Ft"), (None, None))
        self.assertEqual(parse_price("9 990 Ft/hó"), (None, None))
        self.assertEqual(parse_price("részletre 12 000 Ft"), (None, None))
        self.assertEqual(parse_price("törlesztő 8 500 Ft"), (None, None))
        self.assertEqual(parse_price("THM 0% 10 000 Ft"), (None, None))
        self.assertEqual(parse_price("$29.99 per month"), (None, None))
        self.assertEqual(parse_price("$29.99/mo"), (None, None))

    def test_rejects_unit_prices(self) -> None:
        self.assertEqual(parse_price("1 990 Ft/kg"), (None, None))
        self.assertEqual(parse_price("500 Ft/db"), (None, None))
        self.assertEqual(parse_price("890 Ft/l"), (None, None))
        self.assertEqual(parse_price("1 200 Ft/m"), (None, None))
        self.assertEqual(parse_price("4.99 €/kg"), (None, None))
        self.assertEqual(parse_price("2.50 /db"), (None, None))
        self.assertEqual(parse_price("3.10 /l"), (None, None))


if __name__ == "__main__":
    unittest.main()
