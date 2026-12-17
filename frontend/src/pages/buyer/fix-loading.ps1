$p = $args[0]
$c = Get-Content $p -Raw -Encoding utf8
# Match the productLoading early-return block (flexible whitespace/newlines)
$old = "  if (productLoading) {\r\n    return <div className=\"buyer-product-state\" role=\"status\">Loading \r\nproduct details…</div>\r\n  }"
$new = "  if (productLoading) {\r\n    return (\r\n      <div className=\"loading-page\" role=\"status\" aria-label=\"Loading product details\">\r\n        <div className=\"skeleton-card\">\r\n          <div className=\"skeleton-image\" />\r\n          <div className=\"skeleton-text title\" />\r\n          <div className=\"skeleton-text body\" />\r\n          <div className=\"skeleton-text body\" style={{ width: '55%' }} />\r\n          <div className=\"skeleton-text body\" style={{ width: '70%' }} />\r\n        </div>\r\n      </div>\r\n    )\r\n  }"
if ($c.Contains($old)) {
  $c = $c.Replace($old, $new)
  Set-Content $p -Value $c -Encoding utf8
  "REPLACED_OK"
} else {
  "PATTERN_NOT_FOUND"
}
