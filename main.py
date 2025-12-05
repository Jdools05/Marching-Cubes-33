from flask import Flask, send_from_directory, jsonify
import mri_data_reader as mri_reader
import os


# Serve static files from project root so existing files like `index.html`,
# `main.js`, `grid-display.js`, `marching-cubes.js`, etc. are available at their paths.
app = Flask(__name__, static_folder='./static', static_url_path='')

@app.route('/')
def index():
    # serve `index.html` from project root
    return app.send_static_file('index.html')

@app.route('/mri')
def mri_display():
    # serve `index.html` from project root
    return app.send_static_file('mri-display.html')

@app.route('/api/file-options')
def file_options():
    """ provide list of available MRI data files """
    # We want a recursive listing in the nifti directory
    found_files = []
    for root, dirs, files in os.walk('mri-data\\dataset\\Nifti'):
        for file in files:
            found_files.append(file)
    # filter to only include .nii or .nii.gz files
    files = [f for f in found_files if f.endswith('.nii') or f.endswith('.nii.gz')]
    return jsonify(files)

@app.route('/mri-data/<path:filename>')
def mri_data(filename):
    # serve files from `mri-data` directory
    data = mri_reader.load_mri_data(f'mri-data/{filename}')
    return jsonify(data.tolist())

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
