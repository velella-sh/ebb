### Ebb lifecycle data

Use this custom datasource to look up Node.js release lines and their deprecation flags from Ebb.

```json
{
  "customDatasources": {
    "ebb": {
      "defaultRegistryUrlTemplate": "https://velella.sh/ebb/api/v1/renovate/{{packageName}}.json",
      "format": "json"
    }
  },
  "packageRules": [
    {
      "matchDatasources": ["node-version"],
      "matchPackageNames": ["node"],
      "overrideDatasource": "custom.ebb",
      "overridePackageName": "generic/nodejs",
      "versioning": "loose"
    }
  ]
}
```
