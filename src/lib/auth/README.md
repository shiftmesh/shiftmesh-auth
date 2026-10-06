# Auth (not implemented)

This folder is a placeholder for a future session and access-control layer.

Out of scope for the current MVP initialization:

- Login, SSO, or MFA
- Role-based access control
- Session storage
- Audit logging of access to patient records

When this is added, keep PHI off the client where possible, avoid storing patient data in cookies or localStorage, and plan for auditability. Hosting and vendors that handle PHI will need a BAA; that work is not part of this prototype.
