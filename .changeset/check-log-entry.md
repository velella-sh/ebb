---
"@velella/ebb": patch
---

Signature verification now checks the transparency log entry and the certificate's validity, as documented. Before, any log entry was accepted and validity periods were ignored, so a signature made with an expired signing certificate, or never recorded in the public log, could pass. Every published data release still verifies.
