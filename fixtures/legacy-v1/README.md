Schema v1 invoices (superseded). In v1, `issuer*` meant the payer and `recipient*` the payee.
Schema v2 rejects them (`schemaVersion` must be 2).

`invoice-unpayable.v1.json` is the invoice whose fingerprint is the memo of the deliberately
failed Testnet transaction f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789
(op_underfunded). Kept for the record only.
