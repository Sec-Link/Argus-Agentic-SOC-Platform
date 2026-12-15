from types import SimpleNamespace

from django.contrib.auth.models import User
from django.test import SimpleTestCase
from rest_framework.exceptions import PermissionDenied

from accounts.api.serializers import UserPasswordResetSerializer
from accounts.api.views import enforce_user_change_policy


def user(pk, staff=False, superuser=False):
    return SimpleNamespace(pk=pk, is_staff=staff, is_superuser=superuser)


class UserChangePolicyTests(SimpleTestCase):
    def test_staff_cannot_grant_privileges(self):
        staff, target = user(1, staff=True), user(2)
        for flag in ("is_staff", "is_superuser"):
            with self.assertRaises(PermissionDenied):
                enforce_user_change_policy(staff, target, {flag: True})

    def test_staff_cannot_create_privileged_user(self):
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(user(1, staff=True), None, {"is_superuser": True})

    def test_staff_can_edit_ordinary_fields_without_changing_flags(self):
        enforce_user_change_policy(user(1, staff=True), user(2), {"is_staff": False, "first_name": "A"})

    def test_staff_cannot_touch_or_delete_superuser(self):
        staff, root = user(1, staff=True), user(2, superuser=True)
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(staff, root, {"first_name": "A"})
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(staff, root, deleting=True)

    def test_superuser_can_grant_privileges(self):
        enforce_user_change_policy(user(1, superuser=True), user(2), {"is_staff": True, "is_superuser": True})

    def test_nobody_deletes_or_demotes_self(self):
        root = user(1, staff=True, superuser=True)
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(root, root, deleting=True)
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(root, root, {"is_superuser": False})
        with self.assertRaises(PermissionDenied):
            enforce_user_change_policy(root, root, {"is_active": False})


class PasswordResetSerializerTests(SimpleTestCase):
    target = User(username="alice", email="alice@example.com", first_name="Alice", last_name="Smith")  # unsaved

    def run_ser(self, new, confirm):
        s = UserPasswordResetSerializer(data={"new_password": new, "confirm_password": confirm}, context={"target": self.target})
        return s.is_valid(), s.errors

    def test_valid(self):
        ok, _ = self.run_ser("Zx9!kqLm-4471", "Zx9!kqLm-4471")
        self.assertTrue(ok)

    def test_mismatch(self):
        ok, errors = self.run_ser("Zx9!kqLm-4471", "other")
        self.assertFalse(ok)
        self.assertIn("confirm_password", errors)

    def test_weak_and_similar_to_user_rejected(self):
        self.assertFalse(self.run_ser("12345678", "12345678")[0])
        self.assertFalse(self.run_ser("alice@example.com", "alice@example.com")[0])
