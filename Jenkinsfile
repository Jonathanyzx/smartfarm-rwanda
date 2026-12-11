pipeline {
    agent any

    options {
        timestamps()
    }

    environment {
        IMAGE_NAME = 'smartfarm-rwanda'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install dependencies') {
            steps {
                sh 'npm ci'
            }
        }

        stage('Test') {
            steps {
                sh 'npm test'
            }
        }

        stage('Build Docker image') {
            steps {
                sh 'docker build -t "$IMAGE_NAME:$BUILD_NUMBER" .'
            }
        }

        stage('Push image to Docker Hub') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'dockerhub-credentials',
                    usernameVariable: 'DOCKERHUB_USERNAME',
                    passwordVariable: 'DOCKERHUB_TOKEN'
                )]) {
                    script {
                        try {
                            sh '''
                                set +x
                                echo "$DOCKERHUB_TOKEN" | docker login \
                                    --username "$DOCKERHUB_USERNAME" \
                                    --password-stdin
                                docker tag "$IMAGE_NAME:$BUILD_NUMBER" \
                                    "$DOCKERHUB_USERNAME/$IMAGE_NAME:$BUILD_NUMBER"
                                docker push "$DOCKERHUB_USERNAME/$IMAGE_NAME:$BUILD_NUMBER"
                                docker tag "$IMAGE_NAME:$BUILD_NUMBER" \
                                    "$DOCKERHUB_USERNAME/$IMAGE_NAME:latest"
                                docker push "$DOCKERHUB_USERNAME/$IMAGE_NAME:latest"
                            '''
                        } finally {
                            def logoutStatus = sh(
                                returnStatus: true,
                                script: 'docker logout'
                            )
                            if (logoutStatus != 0) {
                                echo 'Docker logout did not complete successfully.'
                            }
                        }
                    }
                }
            }
        }
    }
}
