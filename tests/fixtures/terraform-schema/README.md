These are small, scoped fixtures for the Terraform lifecycle evidence importer.

- `aws-v4.md` keeps the resource and data-source instructions for `aws_s3_bucket_object` from the AWS provider v4.0.0 upgrade guide.
- `azurerm-v4.md` keeps the `azurerm_graph_account` section of the AzureRM v4.0.0 upgrade guide.
- `google-v7.md` keeps the replacement instruction from the Google provider v7.0.0 upgrade guide.
- `azurerm-4.81.0.extract.json` keeps selected keys from the checksum-verified `terraform-schema-azurerm-4.81.0` artifact in [run 47471662468](https://github.com/velella-sh/ebb/actions/runs/47471662468). It is a fixture and excludes the other names in the full artifact. The full artifact contained 1,141 resource schemas, 399 data-source schemas, 39 deprecated resource blocks, six deprecated data-source blocks and 127 attribute deprecation flags.
- `aws-5.100.0.extract.json` and `aws-6.0.0.extract.json` keep three resources and one data source from the same workflow's checksum-verified AWS schema artifacts. Both observe the S3 object deprecation, while the major boundary shows removal of `aws_opsworks_application` and of the `invoke_url` attribute on `aws_api_gateway_deployment`.
