from __future__ import annotations

import unittest

from price_tracker.stock import normalize_availability


class TestStock(unittest.TestCase):
    def test_schema_org_tokens_and_uris(self) -> None:
        self.assertEqual(normalize_availability("http://schema.org/InStock"), ("in_stock", True))
        self.assertEqual(normalize_availability("https://schema.org/OnlineOnly"), ("in_stock", True))
        self.assertEqual(normalize_availability("https://schema.org/OutOfStock"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("SoldOut"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Discontinued"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("PreOrder"), ("preorder", None))
        self.assertEqual(normalize_availability("PreSale"), ("preorder", None))
        self.assertEqual(normalize_availability("BackOrder"), ("preorder", None))
        self.assertEqual(normalize_availability("LimitedAvailability"), ("limited", True))
        self.assertEqual(normalize_availability("InStoreOnly"), ("limited", True))

    def test_hungarian_phrases_and_negatives_first(self) -> None:
        self.assertEqual(normalize_availability("nincs raktáron"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Nincs készleten"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Elfogyott"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Nem elérhető"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Nem kapható"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Átmenetileg nem elérhető"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Kifutott termék"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Megszűnt"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Jelenleg nem rendelhető"), ("out_of_stock", False))

        self.assertEqual(normalize_availability("Külső raktáron"), ("limited", True))
        self.assertEqual(normalize_availability("Utolsó darab"), ("limited", True))
        self.assertEqual(normalize_availability("Csak üzletben"), ("limited", True))
        self.assertEqual(normalize_availability("Szállítói raktáron"), ("limited", True))

        self.assertEqual(normalize_availability("Előrendelhető"), ("preorder", None))
        self.assertEqual(normalize_availability("Rendelésre"), ("preorder", None))
        self.assertEqual(normalize_availability("Hamarosan érkezik"), ("preorder", None))
        self.assertEqual(normalize_availability("Beszerzés alatt"), ("preorder", None))

        self.assertEqual(normalize_availability("Raktáron"), ("in_stock", True))
        self.assertEqual(normalize_availability("Készleten"), ("in_stock", True))
        self.assertEqual(normalize_availability("Azonnal elérhető"), ("in_stock", True))
        self.assertEqual(normalize_availability("Azonnal átvehető"), ("in_stock", True))
        self.assertEqual(normalize_availability("Azonnal szállítható"), ("in_stock", True))

    def test_english_phrases(self) -> None:
        self.assertEqual(normalize_availability("Out of stock"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Sold out"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Currently unavailable"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("Temporarily out of stock"), ("out_of_stock", False))
        self.assertEqual(normalize_availability("No longer available"), ("out_of_stock", False))

        self.assertEqual(normalize_availability("Pre-order now"), ("preorder", None))
        self.assertEqual(normalize_availability("Backorder"), ("preorder", None))

        self.assertEqual(normalize_availability("Low stock"), ("limited", True))
        self.assertEqual(normalize_availability("Only 3 left!"), ("limited", True))
        self.assertEqual(normalize_availability("In store only"), ("limited", True))

        self.assertEqual(normalize_availability("In stock"), ("in_stock", True))
        self.assertEqual(normalize_availability("Available"), ("in_stock", True))
        self.assertEqual(normalize_availability("Ships today"), ("in_stock", True))

    def test_unknown(self) -> None:
        self.assertEqual(normalize_availability("Free shipping"), ("unknown", None))
        self.assertEqual(normalize_availability(""), ("unknown", None))
        self.assertEqual(normalize_availability(None), ("unknown", None))


if __name__ == "__main__":
    unittest.main()
