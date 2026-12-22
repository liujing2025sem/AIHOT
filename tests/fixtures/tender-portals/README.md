# 真实公告样本 · 2026-11-26

| 门户 | 公告原件 | 测试输入 |
| --- | --- | --- |
| Oregon Metro | [4683](https://bidlocker.us/a/oregonmetro/details/6685_4683___Led_Wall_Infrastructure___Oregon_Convention_Center) | HTTP 200，原生 HTML 片段，保留项目表和正文 |
| CanadaBuys | [BCS25-TL-01](https://canadabuys.canada.ca/en/tender-opportunities/tender-notice/bcs25-tl-01) | HTTP 200，原生 HTML 片段，保留 Drupal 字段和说明 |
| Find a Tender | [040716-2025](https://www.find-tender.service.gov.uk/Notice/040716-2025) | 原公告 HTML HTTP 403，保留[官方 OCDS](https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/040716-2025) 的必要字段和[官方日档](https://www.data.gov.uk/dataset/510b7d5e-0d3b-4efe-9cb1-68e911419809/uk-public-procurement-notices-july-2025) 中的单条原始 XML |
| SAM.gov | [19BC4027Q0020](https://sam.gov/workspace/contract/opp/b8b927e49b424f9eaa40119f3f0ca523/view) | HTTP 200 的 Angular 空壳片段和[官方公开 CSV](https://s3.amazonaws.com/falextracts/Contract%20Opportunities/datagov/ContractOpportunitiesFullCSV.csv) 中一条公告的必要列，列值未改写 |
| TED | [143640-2026](https://ted.europa.eu/en/notice/-/detail/143640-2026) | 公告 HTML 和原始 eForms XML HTTP 202 空正文，选用[官方 Search API](https://docs.ted.europa.eu/api/latest/search.html) 的必要字段；[Cellar RDF](https://data.ted.europa.eu/) 只列出公告关系并用于测试人工粘贴提示。这份合同变更的 Search 结果未给出投标截止时间。 |
