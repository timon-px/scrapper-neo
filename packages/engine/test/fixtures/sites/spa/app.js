// SPA fixture: client-side router with 3 states (hash and history API) and CSS-in-JS rules that
// exist only in the CSSOM (insertRule), like styled-components / emotion in production mode.
(function () {
  var style = document.createElement('style');
  style.setAttribute('data-css-in-js', '');
  document.head.appendChild(style);
  style.sheet.insertRule('.css-in-js-title { color: rgb(200, 0, 0); }', 0);
  style.sheet.insertRule('.css-in-js-card { background: url(/spa/img/card-bg.png); }', 1);

  var views = {
    home: '<h1 class="css-in-js-title">Home</h1><p id="state">state-home</p><img src="img/home.png" alt="Home">',
    pricing:
      '<h1 class="css-in-js-title">Pricing</h1><p id="state">state-pricing</p><div class="css-in-js-card">Plans</div>',
    step: '<h1 class="css-in-js-title">Step 3</h1><p id="state">state-step</p><img src="img/step.png" alt="Step">',
  };

  function current() {
    if (/\/spa\/step\/3$/.test(location.pathname)) return 'step';
    if (location.hash === '#/pricing') return 'pricing';
    return 'home';
  }

  function render() {
    var name = current();
    document.getElementById('view').innerHTML = views[name];
    document.title = 'SPA · ' + name.charAt(0).toUpperCase() + name.slice(1);
  }

  document.getElementById('to-step').addEventListener('click', function (e) {
    e.preventDefault();
    history.pushState({}, '', '/spa/step/3');
    render();
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('popstate', render);
  render();
})();
