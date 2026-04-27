import numpy as np
from flask import Flask, send_from_directory, jsonify, send_file, Response, url_for
import mri_data_reader as mri_reader
import os

# Serve static files from project root so existing files like `index.html`,
# `main.js`, `grid-display.js`, `marching-cubes.js`, etc. are available at their paths.
app = Flask(__name__, static_folder='./static', static_url_path='')

@app.route('/')
def index():
    # serve `index.html` from project root
    return app.send_static_file('index.html')

@app.route('/favicon.ico')
def favicon():
    return send_from_directory(os.path.join(app.root_path, 'static'),
                               'favicon.ico', mimetype='image/vnd.microsoft.icon')

@app.route('/mri')
def mri_display():
    # serve `index.html` from project root
    return app.send_static_file('mri-display.html')

@app.route('/tests')
def tests_page():
    # serve tests.html for performance benchmarking
    return app.send_static_file('tests.html')

@app.route('/tests-mc33')
def tests_mc33_page():
    # serve MC33 correctness tests
    return app.send_static_file('tests-mc33-correctness.html')

@app.route('/health')
def health():
    return jsonify(status='ok')

@app.route('/api/file-options')
def file_options():
    return jsonify(mri_reader.file_options())

@app.route('/api/mri-data/<path:filename>')
def mri_data(filename):
    data = mri_reader.mri_data(filename)
    if data is None:
        return jsonify(error='MRI data file not found'), 404
    # normalize data to 0-1
    data = data.astype(np.float32)
    data_min = data.min()
    data_max = data.max()
    data -= data_min
    if data_max > data_min:
        data /= (data_max - data_min)
    # construct binary blob
    # header: [d0, d1, d2, dtype_code, padding...]
    dims = np.array(data.shape, dtype=np.int32).tobytes()
    dtype_code = bytes([1]) + bytes(3)  # float32 = code 1 + 3 bytes padding
    body = data.tobytes()
    blob = dims + dtype_code + body
    return Response(blob, mimetype="application/octet-stream")

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
