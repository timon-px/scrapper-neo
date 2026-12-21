<?php
require __DIR__ . '/config.php';
$title = 'Landing';
?>
<!DOCTYPE html>
<html>
<head>
<title><?php echo $title; ?></title>
<?php include 'head-extra.php'; ?>
<link rel="stylesheet" href="<?= $cssUrl ?>">
</head>
<body class="<?= $bodyClass ?>">
<p>Hello <?php echo $name; ?>, welcome!</p>
<a href="<?= $u ?>">Go</a>
<?php if ($showFooter): ?>
<footer>Footer</footer>
<?php endif; ?>
</body>
</html>
