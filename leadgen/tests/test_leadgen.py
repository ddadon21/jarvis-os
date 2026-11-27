"""Run: python -m unittest discover -s leadgen/tests -t .

The sample notices below are invented (fake names/addresses) in standard
Georgia legal-notice wording. Validate against a real weekly PDF before
trusting the parser on new formats.
"""

from datetime import date
import unittest

from leadgen.notices import parse_text, normalize_address
from leadgen.scoring import Property, score, check_note

SAMPLE = """
GWINNETT DAILY POST LEGAL NOTICES
NOTICE TO DEBTORS AND CREDITORS
All creditors of the Estate of Harold T. Example, deceased, of Gwinnett County, Georgia, are hereby
notified to render in their demands to the undersigned according to law, and all persons indebted to
said estate are required to make immediate payment. This 12th day of November, 2026.
Jane Q. Example, Executrix
45 Sample Oak Lane, Duluth, GA 30096

NOTICE OF SALE UNDER POWER
GEORGIA, GWINNETT COUNTY
Under and by virtue of the Power of Sale contained in a Security Deed given by John Testperson and
Mary Testperson to Fake Mortgage Corp., dated March 3, 2015, will be sold before the courthouse door
in Gwinnett County, Georgia, within the legal hours of sale on the first Tuesday in January, 2027,
the following described property: ALL THAT TRACT OR PARCEL OF LAND lying in Land Lot 45 of the 7th
District. Said property is known as 1234 Placeholder Drive, Lawrenceville, GA 30043, together with
all fixtures. Tax Parcel ID: R7045 123
"""


class NoticeParsing(unittest.TestCase):
    def setUp(self):
        self.notices = parse_text(SAMPLE)

    def test_splits_both_notices(self):
        self.assertEqual([n.kind for n in self.notices], ["PROBATE", "FORECLOSURE"])

    def test_probate_facts(self):
        p = self.notices[0]
        self.assertEqual(p.owner_or_estate, "Harold T. Example")
        self.assertEqual(p.representative, "Jane Q. Example (Executrix)")
        self.assertEqual(p.representative_address, "45 Sample Oak Lane, Duluth, GA 30096")
        # The estate's own property is not in this notice: say so, don't guess.
        self.assertEqual(p.property_address, "")
        self.assertTrue(any("not in notice" in f for f in p.flags))

    def test_foreclosure_facts(self):
        f = self.notices[1]
        self.assertEqual(f.property_address, "1234 Placeholder Drive")
        self.assertEqual(f.city, "Lawrenceville")
        self.assertEqual(f.zip_code, "30043")
        self.assertEqual(f.owner_or_estate, "John Testperson and Mary Testperson")
        self.assertEqual(f.sale_date, "first Tuesday in January, 2027")
        self.assertEqual(f.parcel, "R7045 123")

    def test_repeat_key_ignores_spelling_differences(self):
        self.assertEqual(normalize_address("1234 Placeholder Drive", "30043"), normalize_address("1234 placeholder dr.", "30043"))


class Scoring(unittest.TestCase):
    TODAY = date(2026, 11, 27)

    def test_three_stacked_signals_qualify(self):
        s = score(Property(address="10 Elm St", mailing_address="99 Far Rd, Austin, TX", mailing_state="TX",
                           last_sale_date=date(2009, 5, 1)), self.TODAY)
        self.assertEqual(len(s.signals), 3)  # owned 10+, absentee, out-of-state
        self.assertTrue(s.qualifies)

    def test_two_signals_do_not(self):
        s = score(Property(address="10 Elm St", mailing_address="5 Other St, Duluth, GA", mailing_state="GA",
                           last_sale_date=date(2010, 1, 1)), self.TODAY)
        self.assertEqual(len(s.signals), 2)
        self.assertFalse(s.qualifies)

    def test_recent_purchase_is_rejected(self):
        s = score(Property(address="10 Elm St", last_sale_date=date(2025, 6, 1), probate=True, tax_delinquent=True,
                           code_violations=True), self.TODAY)
        self.assertFalse(s.qualifies)
        self.assertTrue(any("under 2 years" in d for d in s.disqualifiers))

    def test_institutional_owner_and_listing_text_rejected(self):
        self.assertFalse(score(Property(address="1 A St", owner_name="Progress Residential Borrower 9 LLC"), self.TODAY).qualifies)
        s = score(Property(address="1 A St", listing_text="Resident benefit package required. Self-guided tours daily!"), self.TODAY)
        self.assertTrue(s.disqualifiers)

    def test_agent_listed_rejected(self):
        s = score(Property(address="1 A St", listing_text="Listed by Jane Doe, Keller Williams Realty"), self.TODAY)
        self.assertTrue(any("agent" in d for d in s.disqualifiers))
        s2 = score(Property(address="1 A St", listing_text="Listed by property owner"), self.TODAY)
        self.assertFalse(s2.disqualifiers)

    def test_note_rules(self):
        self.assertEqual(check_note("Owned since 2009.\nPossible angle: long-held, between tenants."), [])
        self.assertTrue(check_note("Great pitch here.\nPossible angle: x"))
        self.assertTrue(check_note("Owned since 2009."))


if __name__ == "__main__":
    unittest.main()
